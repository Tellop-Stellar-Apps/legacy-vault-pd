//! Vault: a legacy vault for test money on Stellar's test network.
//!
//! The owner puts test money in, takes it out at any time, and checks in now
//! and then. Every owner call counts as a check-in. If the check-in period
//! passes with no check-in, the heir may take everything, once. After that the
//! vault is closed for good.
//!
//! The owner may come back late: a check-in still counts until the heir has
//! taken the vault. The owner, the heir and the test money's contract are
//! fixed when the vault is published, so a new heir is a new vault. Only the
//! number of days in the check-in period can change, and only the owner
//! changes it.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, token, Address, Env,
};
use stellar_access::ownable;
use stellar_macros::only_owner;

#[cfg(test)]
mod test;

/// The shortest check-in period, in days.
const LEAST_DAYS: u32 = 7;
/// The longest check-in period, in days.
const MOST_DAYS: u32 = 365;
/// A day on the network's clock, in seconds.
const SECONDS_IN_A_DAY: u64 = 86_400;
/// Stellar closes a ledger about every five seconds: 17,280 in a day.
const LEDGERS_IN_A_DAY: u32 = 17_280;
/// The vault's record stays alive for the check-in period and this many days
/// more, so that the heir has time to take the vault.
const KEEP_ALIVE_EXTRA_DAYS: u32 = 30;

/// Every refusal this contract makes, numbered from 900 so that none reads as
/// the test money's or OpenZeppelin's.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The owner and the heir are the same wallet.
    OwnerIsHeir = 900,
    /// The check-in period is shorter than 7 days or longer than 365.
    DaysOutOfRange = 901,
    /// The owner, the heir or the test money's contract is the vault itself.
    ValueIsTheVault = 902,
    /// An amount of zero or less.
    AmountNotPositive = 903,
    /// The owner's wallet holds less than the amount to put in.
    OwnerHasTooLittle = 904,
    /// The vault holds less than the amount to take out.
    NotEnoughInVault = 905,
    /// The check-in period has not passed yet: the heir must wait.
    TooEarly = 906,
    /// The vault is empty: there is nothing for the heir to take.
    NothingToTake = 907,
    /// The heir has taken the vault: it is closed for good.
    VaultClosed = 908,
    /// The owner or the heir is the test money's contract, which is no wallet.
    WalletIsTheMoney = 909,
}

/// Everything the page shows about the vault, in one answer. Times are
/// seconds on the network's clock; amounts are the test money's smallest units.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VaultStatus {
    pub owner: Address,
    pub heir: Address,
    pub money_contract: Address,
    /// The check-in period, in days.
    pub check_in_days: u32,
    /// When the owner last checked in. The heir may take the vault from
    /// `last_check_in + check_in_days * 86_400` on.
    pub last_check_in: u64,
    /// The network's clock at this answer.
    pub now: u64,
    /// What the vault holds now.
    pub balance: i128,
    /// Whether the heir has taken the vault.
    pub closed: bool,
    /// What the heir took; 0 while the vault is open.
    pub taken: i128,
}

// Each key carries the app's own word, so none is one of OpenZeppelin's. The
// owner is OpenZeppelin's own record (`ownable`), in the same instance storage.
#[contracttype]
#[derive(Clone)]
enum DataKey {
    VaultHeir,
    VaultMoney,
    VaultCheckInDays,
    VaultLastCheckIn,
    /// Set once, when the heir takes the vault: the amount taken.
    VaultTaken,
}

#[contract]
pub struct Vault;

#[contractimpl]
impl Vault {
    /// Runs once, when the vault is published: checks and stores its values, and starts the first check-in period.
    pub fn __constructor(
        e: &Env,
        owner: Address,
        heir: Address,
        money_contract: Address,
        check_in_days: u32,
    ) {
        let vault = e.current_contract_address();
        if owner == vault || heir == vault || money_contract == vault {
            panic_with_error!(e, Error::ValueIsTheVault);
        }
        if owner == money_contract || heir == money_contract {
            panic_with_error!(e, Error::WalletIsTheMoney);
        }
        if owner == heir {
            panic_with_error!(e, Error::OwnerIsHeir);
        }
        if !days_in_range(check_in_days) {
            panic_with_error!(e, Error::DaysOutOfRange);
        }
        ownable::set_owner(e, &owner);
        e.storage().instance().set(&DataKey::VaultHeir, &heir);
        e.storage()
            .instance()
            .set(&DataKey::VaultMoney, &money_contract);
        e.storage()
            .instance()
            .set(&DataKey::VaultCheckInDays, &check_in_days);
        record_check_in(e);
    }

    /// Owner only: puts `amount` of the owner's test money into the vault. Counts as a check-in.
    #[only_owner]
    pub fn deposit(e: &Env, amount: i128) -> Result<(), Error> {
        ensure_open(e)?;
        if amount <= 0 {
            return Err(Error::AmountNotPositive);
        }
        let owner = read_owner(e);
        let money = money(e);
        if money.balance(&owner) < amount {
            return Err(Error::OwnerHasTooLittle);
        }
        record_check_in(e);
        money.transfer(&owner, e.current_contract_address(), &amount);
        Ok(())
    }

    /// Owner only: takes `amount` of test money out of the vault, back to the owner. Counts as a check-in.
    #[only_owner]
    pub fn withdraw(e: &Env, amount: i128) -> Result<(), Error> {
        ensure_open(e)?;
        if amount <= 0 {
            return Err(Error::AmountNotPositive);
        }
        let vault = e.current_contract_address();
        let money = money(e);
        if money.balance(&vault) < amount {
            return Err(Error::NotEnoughInVault);
        }
        record_check_in(e);
        money.transfer(&vault, read_owner(e), &amount);
        Ok(())
    }

    /// Owner only: says "I am here". The check-in period starts again from now.
    #[only_owner]
    pub fn check_in(e: &Env) -> Result<(), Error> {
        ensure_open(e)?;
        record_check_in(e);
        keep_money_record_alive(e);
        Ok(())
    }

    /// Owner only: changes the check-in period to `days`, from 7 to 365. Counts as a check-in.
    #[only_owner]
    pub fn set_check_in_days(e: &Env, days: u32) -> Result<(), Error> {
        ensure_open(e)?;
        if !days_in_range(days) {
            return Err(Error::DaysOutOfRange);
        }
        e.storage()
            .instance()
            .set(&DataKey::VaultCheckInDays, &days);
        record_check_in(e);
        keep_money_record_alive(e);
        Ok(())
    }

    /// Heir only: takes everything in the vault, once, when the check-in period has passed with no check-in. The vault is closed afterwards. Answers the amount taken.
    pub fn claim(e: &Env) -> Result<i128, Error> {
        let heir = read_heir(e);
        heir.require_auth();
        ensure_open(e)?;
        if e.ledger().timestamp() < heir_may_take_from(e) {
            return Err(Error::TooEarly);
        }
        let vault = e.current_contract_address();
        let money = money(e);
        let amount = money.balance(&vault);
        if amount <= 0 {
            return Err(Error::NothingToTake);
        }
        // Closed first, then paid. If the payment fails, the whole call fails
        // and the vault stays open.
        e.storage().instance().set(&DataKey::VaultTaken, &amount);
        keep_alive(e);
        money.transfer(&vault, &heir, &amount);
        Ok(amount)
    }

    /// Anyone: the vault's owner and heir, its check-in period, the last check-in, what it holds and whether the heir has taken it.
    pub fn status(e: &Env) -> VaultStatus {
        let taken = read_taken(e);
        VaultStatus {
            owner: read_owner(e),
            heir: read_heir(e),
            money_contract: read_money(e),
            check_in_days: read_days(e),
            last_check_in: read_last_check_in(e),
            now: e.ledger().timestamp(),
            balance: money(e).balance(&e.current_contract_address()),
            closed: taken > 0,
            taken,
        }
    }
}

fn days_in_range(days: u32) -> bool {
    (LEAST_DAYS..=MOST_DAYS).contains(&days)
}

/// The owner, always present: the constructor sets it and no call removes it.
fn read_owner(e: &Env) -> Address {
    ownable::get_owner(e).unwrap()
}

fn read_heir(e: &Env) -> Address {
    e.storage().instance().get(&DataKey::VaultHeir).unwrap()
}

fn read_money(e: &Env) -> Address {
    e.storage().instance().get(&DataKey::VaultMoney).unwrap()
}

fn read_days(e: &Env) -> u32 {
    e.storage()
        .instance()
        .get(&DataKey::VaultCheckInDays)
        .unwrap()
}

fn read_last_check_in(e: &Env) -> u64 {
    e.storage()
        .instance()
        .get(&DataKey::VaultLastCheckIn)
        .unwrap()
}

/// What the heir took, or 0 while the vault is open. A take is never 0.
fn read_taken(e: &Env) -> i128 {
    e.storage()
        .instance()
        .get(&DataKey::VaultTaken)
        .unwrap_or(0)
}

/// The test money's contract, ready to call.
fn money(e: &Env) -> token::TokenClient<'_> {
    token::TokenClient::new(e, &read_money(e))
}

/// Refuses every change once the heir has taken the vault.
fn ensure_open(e: &Env) -> Result<(), Error> {
    if read_taken(e) > 0 {
        return Err(Error::VaultClosed);
    }
    Ok(())
}

/// The first second at which the heir may take the vault: the last check-in
/// plus the whole check-in period.
fn heir_may_take_from(e: &Env) -> u64 {
    let period = u64::from(read_days(e)) * SECONDS_IN_A_DAY;
    read_last_check_in(e).saturating_add(period)
}

/// An owner call counts as a check-in: the period starts again from now.
fn record_check_in(e: &Env) {
    e.storage()
        .instance()
        .set(&DataKey::VaultLastCheckIn, &e.ledger().timestamp());
    keep_alive(e);
}

/// Keeps the vault's whole record alive for the check-in period and 30 days
/// more, or for as long as the network allows when that is shorter.
fn keep_alive(e: &Env) {
    let ledgers = (read_days(e) + KEEP_ALIVE_EXTRA_DAYS)
        .saturating_mul(LEDGERS_IN_A_DAY)
        .min(e.storage().max_ttl());
    e.storage().instance().extend_ttl(ledgers, ledgers);
}

/// Keeps alive what the test money's contract records for the vault: how much
/// the vault holds. That record is the test money's own, so the vault cannot
/// extend it; the test money's contract renews it for about 30 days each time
/// it is read or changed. Putting in and taking out change it. "I am here" and
/// a new period would not touch it, so they read it here.
fn keep_money_record_alive(e: &Env) {
    money(e).balance(&e.current_contract_address());
}
