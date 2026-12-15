//! The vault's tests. Each one publishes a vault inside the test, on a
//! registered asset contract that stands in for the test money, and moves the
//! network's clock with `set_timestamp`. Where a test is about how long the
//! network keeps a record, it moves the ledger number too. Nothing reaches a
//! network or a file.

extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, EnvTestConfig, Ledger as _, MockAuth, MockAuthInvoke,
    },
    token::{StellarAssetClient, TokenClient},
    Env, IntoVal, Symbol, Val, Vec,
};

/// One whole test XLM, in the test money's smallest units.
const XLM: i128 = 10_000_000;
/// A day on the network's clock, in seconds.
const DAY: u64 = 86_400;
/// A day in ledgers: the network closes one about every five seconds.
const LEDGERS_A_DAY: u32 = 17_280;
/// The network's clock when each test vault is published.
const PUBLISHED: u64 = 1_800_000_000;
/// What the owner's wallet holds when a test starts.
const OWNER_STARTS_WITH: i128 = 1_000 * XLM;

/// A test environment that writes no snapshot files.
fn new_env() -> Env {
    Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    })
}

/// A published vault with its owner, its heir and the stand-in test money.
struct World {
    e: Env,
    id: Address,
    vault: VaultClient<'static>,
    money: Address,
    owner: Address,
    heir: Address,
}

impl World {
    /// A vault with a check-in period of `days`, published at `PUBLISHED`.
    /// The owner starts with 1,000 test XLM and the heir with none. Every
    /// signature is mocked unless a test says otherwise.
    fn new(days: u32) -> World {
        let e = new_env();
        e.ledger().set_timestamp(PUBLISHED);
        let owner = Address::generate(&e);
        let heir = Address::generate(&e);
        let money = e
            .register_stellar_asset_contract_v2(Address::generate(&e))
            .address();
        // Registered first: a constructor that asked for a signature fails here, as at publish.
        let id = e.register(
            Vault,
            VaultArgs::__constructor(&owner, &heir, &money, &days),
        );
        e.mock_all_auths();
        StellarAssetClient::new(&e, &money).mint(&owner, &OWNER_STARTS_WITH);
        let vault = VaultClient::new(&e, &id);
        World {
            e,
            id,
            vault,
            money,
            owner,
            heir,
        }
    }

    /// Moves the network's clock to `time`.
    fn at(&self, time: u64) {
        self.e.ledger().set_timestamp(time);
    }

    /// What `who` holds of the test money.
    fn holds(&self, who: &Address) -> i128 {
        TokenClient::new(&self.e, &self.money).balance(who)
    }

    /// From here on only `who` signs, and only the vault's call `call` with `args`.
    fn only_signs(&self, who: &Address, call: &str, args: Vec<Val>) {
        self.e.mock_auths(&[MockAuth {
            address: who,
            invoke: &MockAuthInvoke {
                contract: &self.id,
                fn_name: call,
                args,
                sub_invokes: &[],
            },
        }]);
    }

    /// Lets `days` whole days pass: the clock and the ledger number move
    /// together, as they do on the network.
    fn pass_days(&self, days: u32) {
        let now = self.e.ledger().timestamp();
        let sequence = self.e.ledger().sequence();
        self.e.ledger().set_timestamp(now + u64::from(days) * DAY);
        self.e
            .ledger()
            .set_sequence_number(sequence + days * LEDGERS_A_DAY);
    }

    /// Lets `ledgers` ledgers pass, with the clock left where it is.
    fn pass_ledgers(&self, ledgers: u32) {
        let sequence = self.e.ledger().sequence();
        self.e.ledger().set_sequence_number(sequence + ledgers);
    }

    /// For how many more ledgers the network keeps the vault's record.
    fn record_lives_for(&self) -> u32 {
        self.e
            .as_contract(&self.id, || self.e.storage().instance().get_ttl())
    }

    /// For how many more ledgers the test money's contract keeps its own
    /// record of what the vault holds. The asset contract files that record
    /// under the word "Balance" and the holder's address.
    fn money_record_lives_for(&self) -> u32 {
        let record = (Symbol::new(&self.e, "Balance"), self.id.clone());
        self.e.as_contract(&self.money, || {
            self.e.storage().persistent().get_ttl(&record)
        })
    }
}

/// A stand-in for a money contract whose payments always fail: it says that
/// everyone holds 5 units, and refuses to move any of them.
#[contract]
pub struct MoneyThatNeverPays;

#[contractimpl]
impl MoneyThatNeverPays {
    pub fn balance(_e: Env, _id: Address) -> i128 {
        5
    }

    pub fn transfer(_e: Env, _from: Address, _to: Address, _amount: i128) {
        panic!("this money never moves");
    }
}

/* ------------------------------------------------------------------------ */
/* Publishing: the constructor's values                                     */
/* ------------------------------------------------------------------------ */

#[test]
fn a_new_vault_is_open_and_empty_and_its_first_period_starts_when_it_is_published() {
    let w = World::new(30);
    assert_eq!(
        w.vault.status(),
        VaultStatus {
            owner: w.owner.clone(),
            heir: w.heir.clone(),
            money_contract: w.money.clone(),
            check_in_days: 30,
            last_check_in: PUBLISHED,
            now: PUBLISHED,
            balance: 0,
            closed: false,
            taken: 0,
        }
    );
}

#[test]
fn the_shortest_and_the_longest_period_are_7_and_365_days() {
    assert_eq!(World::new(7).vault.status().check_in_days, 7);
    assert_eq!(World::new(8).vault.status().check_in_days, 8);
    assert_eq!(World::new(364).vault.status().check_in_days, 364);
    assert_eq!(World::new(365).vault.status().check_in_days, 365);
}

#[test]
#[should_panic(expected = "Error(Contract, #901)")]
fn a_vault_with_a_period_of_6_days_is_not_published() {
    World::new(6);
}

#[test]
#[should_panic(expected = "Error(Contract, #901)")]
fn a_vault_with_a_period_of_366_days_is_not_published() {
    World::new(366);
}

#[test]
#[should_panic(expected = "Error(Contract, #901)")]
fn a_vault_with_a_period_of_0_days_is_not_published() {
    World::new(0);
}

#[test]
#[should_panic(expected = "Error(Contract, #900)")]
fn the_owner_and_the_heir_must_be_two_wallets() {
    let e = new_env();
    let both = Address::generate(&e);
    let money = Address::generate(&e);
    e.register(Vault, VaultArgs::__constructor(&both, &both, &money, &7u32));
}

#[test]
#[should_panic(expected = "Error(Contract, #902)")]
fn the_vault_cannot_be_its_own_owner() {
    let e = new_env();
    let id = Address::generate(&e);
    let (heir, money) = (Address::generate(&e), Address::generate(&e));
    e.register_at(
        &id,
        Vault,
        VaultArgs::__constructor(&id, &heir, &money, &7u32),
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #902)")]
fn the_vault_cannot_be_its_own_heir() {
    let e = new_env();
    let id = Address::generate(&e);
    let (owner, money) = (Address::generate(&e), Address::generate(&e));
    e.register_at(
        &id,
        Vault,
        VaultArgs::__constructor(&owner, &id, &money, &7u32),
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #902)")]
fn the_vault_cannot_be_its_own_test_money() {
    let e = new_env();
    let id = Address::generate(&e);
    let (owner, heir) = (Address::generate(&e), Address::generate(&e));
    e.register_at(
        &id,
        Vault,
        VaultArgs::__constructor(&owner, &heir, &id, &7u32),
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #909)")]
fn the_test_money_cannot_be_the_owner() {
    let e = new_env();
    let (heir, money) = (Address::generate(&e), Address::generate(&e));
    e.register(Vault, VaultArgs::__constructor(&money, &heir, &money, &7u32));
}

#[test]
#[should_panic(expected = "Error(Contract, #909)")]
fn the_test_money_cannot_be_the_heir() {
    let e = new_env();
    let (owner, money) = (Address::generate(&e), Address::generate(&e));
    e.register(
        Vault,
        VaultArgs::__constructor(&owner, &money, &money, &7u32),
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #901)")]
fn a_vault_with_the_largest_number_of_days_is_not_published() {
    World::new(u32::MAX);
}

/* ------------------------------------------------------------------------ */
/* The owner: put in, take out, check in, change the period                 */
/* ------------------------------------------------------------------------ */

#[test]
fn the_owner_puts_test_money_in_and_it_moves_to_the_last_unit() {
    let w = World::new(7);
    let amount = 12 * XLM + 3_456_789;
    w.vault.deposit(&amount);
    assert_eq!(w.holds(&w.id), amount);
    assert_eq!(w.holds(&w.owner), OWNER_STARTS_WITH - amount);
    assert_eq!(w.vault.status().balance, amount);
    assert_eq!(w.holds(&w.heir), 0);
}

#[test]
fn an_amount_to_put_in_is_1_unit_or_more() {
    let w = World::new(7);
    assert_eq!(w.vault.try_deposit(&-1), Err(Ok(Error::AmountNotPositive)));
    assert_eq!(w.vault.try_deposit(&0), Err(Ok(Error::AmountNotPositive)));
    assert_eq!(w.vault.status().balance, 0);
    w.vault.deposit(&1);
    assert_eq!(w.vault.status().balance, 1);
}

#[test]
fn the_owner_puts_in_all_they_have_but_not_one_unit_more() {
    let w = World::new(7);
    assert_eq!(
        w.vault.try_deposit(&(OWNER_STARTS_WITH + 1)),
        Err(Ok(Error::OwnerHasTooLittle))
    );
    assert_eq!(w.holds(&w.owner), OWNER_STARTS_WITH);
    w.vault.deposit(&(OWNER_STARTS_WITH - 1));
    assert_eq!(w.vault.try_deposit(&2), Err(Ok(Error::OwnerHasTooLittle)));
    w.vault.deposit(&1);
    assert_eq!(w.holds(&w.owner), 0);
    assert_eq!(w.vault.status().balance, OWNER_STARTS_WITH);
}

#[test]
fn the_owner_takes_test_money_out_at_any_time() {
    let w = World::new(7);
    w.vault.deposit(&(50 * XLM));
    let amount = 20 * XLM + 1;
    w.vault.withdraw(&amount);
    assert_eq!(w.holds(&w.id), 50 * XLM - amount);
    assert_eq!(w.holds(&w.owner), OWNER_STARTS_WITH - 50 * XLM + amount);
    // Even after the period has passed, as long as the heir has not taken the vault.
    w.at(PUBLISHED + 8 * DAY);
    w.vault.withdraw(&XLM);
    assert_eq!(w.vault.status().balance, 50 * XLM - amount - XLM);
}

#[test]
fn an_amount_to_take_out_is_1_unit_or_more() {
    let w = World::new(7);
    w.vault.deposit(&(5 * XLM));
    assert_eq!(w.vault.try_withdraw(&-1), Err(Ok(Error::AmountNotPositive)));
    assert_eq!(w.vault.try_withdraw(&0), Err(Ok(Error::AmountNotPositive)));
    assert_eq!(w.vault.status().balance, 5 * XLM);
    w.vault.withdraw(&1);
    assert_eq!(w.vault.status().balance, 5 * XLM - 1);
}

#[test]
fn the_owner_takes_out_all_the_vault_holds_but_not_one_unit_more() {
    let w = World::new(7);
    w.vault.deposit(&(5 * XLM));
    assert_eq!(
        w.vault.try_withdraw(&(5 * XLM + 1)),
        Err(Ok(Error::NotEnoughInVault))
    );
    assert_eq!(w.vault.status().balance, 5 * XLM);
    w.vault.withdraw(&(5 * XLM - 1));
    assert_eq!(w.vault.try_withdraw(&2), Err(Ok(Error::NotEnoughInVault)));
    w.vault.withdraw(&1);
    assert_eq!(w.vault.status().balance, 0);
    assert_eq!(w.holds(&w.owner), OWNER_STARTS_WITH);
    assert_eq!(w.vault.try_withdraw(&1), Err(Ok(Error::NotEnoughInVault)));
}

#[test]
fn i_am_here_starts_the_period_again() {
    let w = World::new(7);
    w.vault.deposit(&(10 * XLM));
    w.at(PUBLISHED + 6 * DAY);
    w.vault.check_in();
    let status = w.vault.status();
    assert_eq!(status.last_check_in, PUBLISHED + 6 * DAY);
    assert_eq!(status.now, PUBLISHED + 6 * DAY);
    // The first period would have ended now; the new one has six days left.
    w.at(PUBLISHED + 7 * DAY);
    assert_eq!(w.vault.try_claim(), Err(Ok(Error::TooEarly)));
    w.at(PUBLISHED + 13 * DAY - 1);
    assert_eq!(w.vault.try_claim(), Err(Ok(Error::TooEarly)));
    w.at(PUBLISHED + 13 * DAY);
    assert_eq!(w.vault.claim(), 10 * XLM);
}

#[test]
fn every_owner_call_counts_as_a_check_in() {
    let w = World::new(7);
    w.at(PUBLISHED + 100);
    w.vault.deposit(&(10 * XLM));
    assert_eq!(w.vault.status().last_check_in, PUBLISHED + 100);
    w.at(PUBLISHED + 200);
    w.vault.withdraw(&XLM);
    assert_eq!(w.vault.status().last_check_in, PUBLISHED + 200);
    w.at(PUBLISHED + 300);
    w.vault.check_in();
    assert_eq!(w.vault.status().last_check_in, PUBLISHED + 300);
    w.at(PUBLISHED + 400);
    w.vault.set_check_in_days(&8);
    assert_eq!(w.vault.status().last_check_in, PUBLISHED + 400);
}

#[test]
fn a_refused_owner_call_is_no_check_in() {
    let w = World::new(7);
    w.vault.deposit(&XLM);
    w.at(PUBLISHED + 500);
    assert_eq!(w.vault.try_deposit(&0), Err(Ok(Error::AmountNotPositive)));
    assert_eq!(
        w.vault.try_withdraw(&(2 * XLM)),
        Err(Ok(Error::NotEnoughInVault))
    );
    assert_eq!(
        w.vault.try_set_check_in_days(&6),
        Err(Ok(Error::DaysOutOfRange))
    );
    assert_eq!(w.vault.status().last_check_in, PUBLISHED);
}

#[test]
fn the_owner_comes_back_late_and_the_heir_must_wait_again() {
    let w = World::new(7);
    w.vault.deposit(&(10 * XLM));
    // The period passed, and the heir has not taken the vault yet.
    w.at(PUBLISHED + 9 * DAY);
    w.vault.check_in();
    assert_eq!(w.vault.try_claim(), Err(Ok(Error::TooEarly)));
    assert_eq!(w.vault.status().closed, false);
    w.at(PUBLISHED + 16 * DAY);
    assert_eq!(w.vault.claim(), 10 * XLM);
}

#[test]
fn the_owner_changes_the_period_from_7_to_365_days_and_no_further() {
    let w = World::new(30);
    assert_eq!(
        w.vault.try_set_check_in_days(&6),
        Err(Ok(Error::DaysOutOfRange))
    );
    assert_eq!(
        w.vault.try_set_check_in_days(&366),
        Err(Ok(Error::DaysOutOfRange))
    );
    assert_eq!(
        w.vault.try_set_check_in_days(&0),
        Err(Ok(Error::DaysOutOfRange))
    );
    assert_eq!(w.vault.status().check_in_days, 30);
    for days in [7u32, 8, 364, 365] {
        w.vault.set_check_in_days(&days);
        assert_eq!(w.vault.status().check_in_days, days);
    }
}

#[test]
fn the_largest_numbers_are_refused_by_their_own_number_and_nothing_overflows() {
    let w = World::new(7);
    assert_eq!(
        w.vault.try_set_check_in_days(&u32::MAX),
        Err(Ok(Error::DaysOutOfRange))
    );
    // The keep-alive adds 30 days to the period: a number that would wrap there is refused first.
    assert_eq!(
        w.vault.try_set_check_in_days(&(u32::MAX - 29)),
        Err(Ok(Error::DaysOutOfRange))
    );
    assert_eq!(
        w.vault.try_deposit(&i128::MAX),
        Err(Ok(Error::OwnerHasTooLittle))
    );
    assert_eq!(
        w.vault.try_deposit(&i128::MIN),
        Err(Ok(Error::AmountNotPositive))
    );
    assert_eq!(
        w.vault.try_withdraw(&i128::MAX),
        Err(Ok(Error::NotEnoughInVault))
    );
    assert_eq!(
        w.vault.try_withdraw(&i128::MIN),
        Err(Ok(Error::AmountNotPositive))
    );
    // A clock at the very end of its range: the heir's moment stops at the last second and never wraps to 0.
    w.at(u64::MAX - 10);
    w.vault.check_in();
    assert_eq!(w.vault.try_claim(), Err(Ok(Error::TooEarly)));
    w.at(u64::MAX);
    assert_eq!(w.vault.try_claim(), Err(Ok(Error::NothingToTake)));
}

#[test]
fn a_new_period_counts_from_the_change() {
    let w = World::new(30);
    w.vault.deposit(&(10 * XLM));
    w.at(PUBLISHED + 2 * DAY);
    w.vault.set_check_in_days(&7);
    // Seven days from the change, not from the day the vault was published.
    w.at(PUBLISHED + 9 * DAY - 1);
    assert_eq!(w.vault.try_claim(), Err(Ok(Error::TooEarly)));
    w.at(PUBLISHED + 9 * DAY);
    assert_eq!(w.vault.claim(), 10 * XLM);
}

/* ------------------------------------------------------------------------ */
/* The heir: one take, when the time has come                               */
/* ------------------------------------------------------------------------ */

#[test]
fn the_heir_waits_for_the_whole_period_and_not_one_second_more() {
    for days in [7u32, 365] {
        let period = u64::from(days) * DAY;
        for (after, may_take) in [(period - 1, false), (period, true), (period + 1, true)] {
            let w = World::new(days);
            w.vault.deposit(&(40 * XLM));
            w.at(PUBLISHED + after);
            if may_take {
                assert_eq!(w.vault.claim(), 40 * XLM, "{days} days, {after} seconds");
            } else {
                assert_eq!(
                    w.vault.try_claim(),
                    Err(Ok(Error::TooEarly)),
                    "{days} days, {after} seconds"
                );
                assert_eq!(w.holds(&w.heir), 0);
            }
        }
    }
}

#[test]
fn the_heir_takes_everything_and_the_vault_is_closed() {
    let w = World::new(7);
    let amount = 77 * XLM + 7;
    w.vault.deposit(&amount);
    w.at(PUBLISHED + 7 * DAY);
    assert_eq!(w.vault.claim(), amount);
    assert_eq!(w.holds(&w.heir), amount);
    assert_eq!(w.holds(&w.id), 0);
    assert_eq!(w.holds(&w.owner), OWNER_STARTS_WITH - amount);
    let status = w.vault.status();
    assert_eq!(status.closed, true);
    assert_eq!(status.taken, amount);
    assert_eq!(status.balance, 0);
    // The owner's last check-in stays as it was.
    assert_eq!(status.last_check_in, PUBLISHED);
}

#[test]
fn a_closed_vault_refuses_every_change_and_still_answers() {
    let w = World::new(7);
    w.vault.deposit(&(10 * XLM));
    w.at(PUBLISHED + 7 * DAY);
    w.vault.claim();
    let closed = w.vault.status();
    w.at(PUBLISHED + 30 * DAY);
    assert_eq!(w.vault.try_deposit(&XLM), Err(Ok(Error::VaultClosed)));
    assert_eq!(w.vault.try_withdraw(&XLM), Err(Ok(Error::VaultClosed)));
    assert_eq!(w.vault.try_check_in(), Err(Ok(Error::VaultClosed)));
    assert_eq!(
        w.vault.try_set_check_in_days(&30),
        Err(Ok(Error::VaultClosed))
    );
    // The heir takes once: there is no second take.
    assert_eq!(w.vault.try_claim(), Err(Ok(Error::VaultClosed)));
    assert_eq!(
        w.vault.status(),
        VaultStatus {
            now: PUBLISHED + 30 * DAY,
            ..closed
        }
    );
    assert_eq!(w.holds(&w.heir), 10 * XLM);
    assert_eq!(w.holds(&w.owner), OWNER_STARTS_WITH - 10 * XLM);
}

#[test]
fn an_empty_vault_gives_the_heir_nothing_to_take_and_stays_open() {
    let w = World::new(7);
    w.at(PUBLISHED + 7 * DAY);
    assert_eq!(w.vault.try_claim(), Err(Ok(Error::NothingToTake)));
    assert_eq!(w.vault.status().closed, false);
    // One unit is enough to take; the owner can still put it in.
    w.vault.deposit(&1);
    w.at(PUBLISHED + 14 * DAY);
    assert_eq!(w.vault.claim(), 1);
    assert_eq!(w.vault.status().taken, 1);
}

#[test]
fn test_money_sent_straight_to_the_vault_is_part_of_what_it_holds() {
    let w = World::new(7);
    w.vault.deposit(&(10 * XLM));
    // A plain payment to the vault's address, not through `deposit`.
    TokenClient::new(&w.e, &w.money).transfer(&w.owner, &w.id, &(3 * XLM));
    assert_eq!(w.vault.status().balance, 13 * XLM);
    w.vault.withdraw(&(12 * XLM));
    w.at(PUBLISHED + 7 * DAY);
    assert_eq!(w.vault.claim(), XLM);
    assert_eq!(w.holds(&w.id), 0);
}

#[test]
fn test_money_in_and_out_adds_up_to_the_last_unit() {
    let w = World::new(7);
    let all = |w: &World| w.holds(&w.owner) + w.holds(&w.id) + w.holds(&w.heir);
    w.vault.deposit(&(100 * XLM + 1));
    w.vault.deposit(&9_999_999);
    w.vault.withdraw(&(33 * XLM + 3_333_333));
    w.vault.deposit(&7);
    let in_vault = 100 * XLM + 1 + 9_999_999 - (33 * XLM + 3_333_333) + 7;
    assert_eq!(w.holds(&w.id), in_vault);
    assert_eq!(w.holds(&w.owner), OWNER_STARTS_WITH - in_vault);
    assert_eq!(all(&w), OWNER_STARTS_WITH);
    w.at(PUBLISHED + 7 * DAY);
    assert_eq!(w.vault.claim(), in_vault);
    assert_eq!(w.holds(&w.heir), in_vault);
    assert_eq!(w.holds(&w.id), 0);
    assert_eq!(all(&w), OWNER_STARTS_WITH);
}

#[test]
fn a_take_whose_payment_fails_leaves_the_vault_open() {
    let e = new_env();
    e.ledger().set_timestamp(PUBLISHED);
    let (owner, heir) = (Address::generate(&e), Address::generate(&e));
    let money = e.register(MoneyThatNeverPays, ());
    let id = e.register(
        Vault,
        VaultArgs::__constructor(&owner, &heir, &money, &7u32),
    );
    e.mock_all_auths();
    let vault = VaultClient::new(&e, &id);
    e.ledger().set_timestamp(PUBLISHED + 7 * DAY);
    // The time has come and the vault holds something, but the payment fails:
    // the whole take fails with it, and the closed mark is not kept.
    assert!(vault.try_claim().is_err());
    let status = vault.status();
    assert_eq!(status.closed, false);
    assert_eq!(status.taken, 0);
    // The owner's take-out fails the same way, and a failed call is no check-in.
    assert!(vault.try_withdraw(&1).is_err());
    assert_eq!(vault.status().last_check_in, PUBLISHED);
}

/* ------------------------------------------------------------------------ */
/* Who may call                                                             */
/* ------------------------------------------------------------------------ */

#[test]
fn nobody_changes_the_vault_without_a_signature() {
    let w = World::new(7);
    w.vault.deposit(&(10 * XLM));
    w.at(PUBLISHED + 7 * DAY);
    let before = w.vault.status();
    // From here on nobody signs anything.
    w.e.set_auths(&[]);
    assert!(w.vault.try_deposit(&XLM).is_err());
    assert!(w.vault.try_withdraw(&XLM).is_err());
    assert!(w.vault.try_check_in().is_err());
    assert!(w.vault.try_set_check_in_days(&30).is_err());
    assert!(w.vault.try_claim().is_err());
    // Reading needs no signature, and nothing changed.
    assert_eq!(w.vault.status(), before);
    assert_eq!(w.holds(&w.heir), 0);
}

#[test]
fn the_heir_and_a_stranger_cannot_make_the_owners_calls() {
    let w = World::new(7);
    w.vault.deposit(&(10 * XLM));
    w.at(PUBLISHED + DAY);
    let before = w.vault.status();
    let stranger = Address::generate(&w.e);
    for who in [&w.heir, &stranger] {
        w.only_signs(who, "deposit", (XLM,).into_val(&w.e));
        assert!(w.vault.try_deposit(&XLM).is_err());
        w.only_signs(who, "withdraw", (XLM,).into_val(&w.e));
        assert!(w.vault.try_withdraw(&XLM).is_err());
        w.only_signs(who, "check_in", ().into_val(&w.e));
        assert!(w.vault.try_check_in().is_err());
        w.only_signs(who, "set_check_in_days", (30u32,).into_val(&w.e));
        assert!(w.vault.try_set_check_in_days(&30).is_err());
    }
    assert_eq!(w.vault.status(), before);
    // The same calls with the owner's own signature go through.
    w.only_signs(&w.owner, "check_in", ().into_val(&w.e));
    w.vault.check_in();
    w.only_signs(&w.owner, "set_check_in_days", (30u32,).into_val(&w.e));
    w.vault.set_check_in_days(&30);
    w.only_signs(&w.owner, "withdraw", (XLM,).into_val(&w.e));
    w.vault.withdraw(&XLM);
    assert_eq!(w.vault.status().check_in_days, 30);
    assert_eq!(w.vault.status().balance, 9 * XLM);
}

#[test]
fn one_owner_signature_covers_the_deposit_and_the_move_of_its_test_money() {
    let w = World::new(7);
    w.e.mock_auths(&[MockAuth {
        address: &w.owner,
        invoke: &MockAuthInvoke {
            contract: &w.id,
            fn_name: "deposit",
            args: (5 * XLM,).into_val(&w.e),
            sub_invokes: &[MockAuthInvoke {
                contract: &w.money,
                fn_name: "transfer",
                args: (&w.owner, &w.id, 5 * XLM).into_val(&w.e),
                sub_invokes: &[],
            }],
        },
    }]);
    w.vault.deposit(&(5 * XLM));
    assert_eq!(w.vault.status().balance, 5 * XLM);
    // That signature was for 5 test XLM: it does not put in 6.
    assert!(w.vault.try_deposit(&(6 * XLM)).is_err());
    assert_eq!(w.vault.status().balance, 5 * XLM);
}

#[test]
fn the_owner_and_a_stranger_cannot_take_the_vault_as_the_heir() {
    let w = World::new(7);
    w.vault.deposit(&(10 * XLM));
    w.at(PUBLISHED + 7 * DAY);
    let stranger = Address::generate(&w.e);
    for who in [&w.owner, &stranger] {
        w.only_signs(who, "claim", ().into_val(&w.e));
        assert!(w.vault.try_claim().is_err());
    }
    assert_eq!(w.vault.status().closed, false);
    assert_eq!(w.holds(&w.id), 10 * XLM);
    // The heir's own signature takes it, and the test money goes to the heir.
    w.only_signs(&w.heir, "claim", ().into_val(&w.e));
    assert_eq!(w.vault.claim(), 10 * XLM);
    assert_eq!(w.holds(&w.heir), 10 * XLM);
    assert_eq!(w.holds(&stranger), 0);
}

/* ------------------------------------------------------------------------ */
/* Staying alive on the network                                             */
/* ------------------------------------------------------------------------ */

#[test]
fn each_owner_call_keeps_the_record_alive_for_the_period_and_30_days_more() {
    let w = World::new(7);
    assert_eq!(w.record_lives_for(), (7 + 30) * LEDGERS_A_DAY);
    // 100,000 ledgers later the record has that much less time, until the owner checks in.
    w.pass_ledgers(100_000);
    assert_eq!(w.record_lives_for(), (7 + 30) * LEDGERS_A_DAY - 100_000);
    w.vault.check_in();
    assert_eq!(w.record_lives_for(), (7 + 30) * LEDGERS_A_DAY);
    // A longer period asks for more.
    w.vault.set_check_in_days(&60);
    assert_eq!(w.record_lives_for(), (60 + 30) * LEDGERS_A_DAY);
    // Putting in keeps it alive too.
    w.pass_ledgers(100_000);
    assert_eq!(w.record_lives_for(), (60 + 30) * LEDGERS_A_DAY - 100_000);
    w.vault.deposit(&XLM);
    assert_eq!(w.record_lives_for(), (60 + 30) * LEDGERS_A_DAY);
    // And so does taking out.
    w.pass_ledgers(100_000);
    assert_eq!(w.record_lives_for(), (60 + 30) * LEDGERS_A_DAY - 100_000);
    w.vault.withdraw(&XLM);
    assert_eq!(w.record_lives_for(), (60 + 30) * LEDGERS_A_DAY);
}

#[test]
fn i_am_here_and_a_new_period_renew_what_the_test_money_records_for_the_vault() {
    let w = World::new(7);
    w.vault.deposit(&(10 * XLM));
    // The test money's contract keeps its record of what the vault holds for 30 days.
    assert_eq!(w.money_record_lives_for(), 30 * LEDGERS_A_DAY);
    // A faithful owner says "I am here" every six days, for 48 days: the record never runs down.
    for _ in 0..8 {
        w.pass_days(6);
        assert_eq!(w.money_record_lives_for(), 24 * LEDGERS_A_DAY);
        w.vault.check_in();
        assert_eq!(w.money_record_lives_for(), 30 * LEDGERS_A_DAY);
        assert_eq!(w.record_lives_for(), (7 + 30) * LEDGERS_A_DAY);
    }
    // A new period renews it as well.
    w.pass_days(6);
    w.vault.set_check_in_days(&8);
    assert_eq!(w.money_record_lives_for(), 30 * LEDGERS_A_DAY);
    assert_eq!(w.holds(&w.id), 10 * XLM);
}

#[test]
fn the_heir_is_paid_after_the_test_moneys_record_of_the_vault_ran_out() {
    // A period longer than the 30 days the test money keeps a quiet record.
    let w = World::new(60);
    w.vault.deposit(&(10 * XLM));
    assert_eq!(w.money_record_lives_for(), 30 * LEDGERS_A_DAY);
    // The owner stays away for the whole period. On day 30 that record ran
    // out; the vault's own record lives for 90 days.
    w.pass_days(60);
    assert_eq!(w.record_lives_for(), 30 * LEDGERS_A_DAY);
    // The test host brings the record back when the take touches it, and the
    // take pays everything. This holds the contract's side only: on the test
    // network the take must restore that record as well, and no test here can
    // show that.
    assert_eq!(w.vault.claim(), 10 * XLM);
    assert_eq!(w.holds(&w.heir), 10 * XLM);
    assert_eq!(w.holds(&w.id), 0);
}

#[test]
fn a_period_longer_than_the_network_keeps_a_record_gets_the_most_it_allows() {
    let w = World::new(365);
    let most = w.e.as_contract(&w.id, || w.e.storage().max_ttl());
    assert!(most < (365 + 30) * LEDGERS_A_DAY);
    assert_eq!(w.record_lives_for(), most);
}

#[test]
fn the_heirs_take_keeps_the_closed_vault_readable() {
    let w = World::new(7);
    w.vault.deposit(&XLM);
    w.at(PUBLISHED + 7 * DAY);
    w.pass_ledgers(100_000);
    w.vault.claim();
    assert_eq!(w.record_lives_for(), (7 + 30) * LEDGERS_A_DAY);
}
