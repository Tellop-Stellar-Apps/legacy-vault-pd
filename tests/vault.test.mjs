/**
 * The app's calls to its legacy vault contract (`lib/stellar/vault.ts`),
 * against the stand-in RPC service of `tests/fixtures/stellar/fake-network.mjs`.
 *
 * Held here:
 *  - the vault is one read-only read of exactly `status`, and its answer is
 *    checked field by field, each limit exactly on it and one past it;
 *  - the heir's moment is the last check-in plus the whole period, to the second;
 *  - each of the contract's refusal numbers has a name, and the library's
 *    names and bounds are the ones in the contract's own source;
 *  - the owner's four changes and the heir's one carry the right call and
 *    arguments, prepared for the wallet that signs, and name nobody else;
 *  - the contract's refusals come back with their number before anything is
 *    signed, and a change from the wrong wallet is `needs-another-signature`;
 *  - a change asks the wallet before anything is sent, and a sent change keeps
 *    its reference only where it is, or may be, on the network.
 *
 * Nothing reaches the network, and nothing is written to the console.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { Address, StrKey, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk';

import { READ_ONLY_SOURCE } from '../lib/stellar/fundraiser.ts';
import {
  CHECK_IN_DAYS,
  checkIn,
  claimVault,
  depositToVault,
  heirMayTakeFrom,
  prepareCheckIn,
  prepareClaim,
  prepareDeposit,
  prepareSetCheckInDays,
  prepareWithdraw,
  readVault,
  sendSignedVaultChange,
  setCheckInDays,
  vaultFromAnswer,
  vaultRefusal,
  withdrawFromVault,
} from '../lib/stellar/vault.ts';
import {
  CONTRACT_ID,
  ENDPOINTS,
  FRIEND,
  WALLET,
  captureConsole,
  diagnosticContractError,
  installFakeNetwork,
  invocationOf,
  ledgerEntriesForAccount,
  readBack,
  scAddress,
  scBool,
  scI128,
  scU64,
  sendAnswer,
  signAs,
  simulationError,
  simulationSuccess,
  sorobanData,
  sourceAccountSignatureEntry,
  testAccount,
  transactionAnswer,
} from './fixtures/stellar/fake-network.mjs';

const OWNER = WALLET.publicKey();
const HEIR = FRIEND.publicKey();
const STRANGER = testAccount(4);
/** A contract's address that is not the vault's: it stands in for the test money's. */
const MONEY = StrKey.encodeContract(Buffer.alloc(32, 5));

const DAY = 86_400;
const XLM = BigInt(10_000_000);
/** The network's clock at the last check-in, and at the reading two days later. */
const LAST_CHECK_IN = 1_800_000_000;
const NOW = LAST_CHECK_IN + 2 * DAY;
const U64_MOST = BigInt('18446744073709551615');

async function withNetwork(check) {
  const network = installFakeNetwork();
  const quiet = captureConsole();
  try {
    await check(network);
  } finally {
    quiet.restore();
    network.restore();
  }
  assert.deepEqual(quiet.seen, [], 'nothing was written to the console');
  assert.deepEqual(network.unexpected, [], 'every request went to an address the stand-in answers');
}

const xdrOf = (values) => values.map((value) => value.toXDR('base64'));
const scU32 = (value) => xdr.ScVal.scvU32(value);

/* ------------------------------------------------------------------------ */
/* Reading the vault                                                        */
/* ------------------------------------------------------------------------ */

/** The contract's `status` fields as the network gives them; `overrides` replaces or adds fields, `undefined` removes one. */
function statusFields(overrides = {}) {
  const fields = {
    owner: scAddress(OWNER),
    heir: scAddress(HEIR),
    money_contract: scAddress(MONEY),
    check_in_days: scU32(30),
    last_check_in: scU64(LAST_CHECK_IN),
    now: scU64(NOW),
    balance: scI128(BigInt(125) * XLM + BigInt(1)),
    closed: scBool(false),
    taken: scI128(0),
    ...overrides,
  };
  for (const name of Object.keys(fields)) if (fields[name] === undefined) delete fields[name];
  return fields;
}

/** A struct as the network keeps it: a map with its field names as symbols, in order. */
function struct(fields) {
  return xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((name) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val: fields[name] })),
  );
}

const statusAnswer = (overrides) => struct(statusFields(overrides));

/** An answer as the Stellar SDK reads it: the same conversion `readContract` makes before the library checks it. */
const readNative = (answer) => scValToNative(answer);

/** Answers every read-only simulation with `answer`, and records what was asked. */
function answerRead(network, answer) {
  const asked = [];
  network.rpc('simulateTransaction', (params) => {
    const simulated = readBack(params.transaction);
    asked.push({ source: simulated.source, signatures: simulated.signatures.length, ...invocationOf(simulated) });
    return answer instanceof xdr.ScVal ? simulationSuccess(answer) : answer();
  });
  return asked;
}

test('the vault is one read-only read of status, given in the page’s own names', async () => {
  await withNetwork(async (network) => {
    const asked = answerRead(network, statusAnswer());
    assert.deepEqual(await readVault(CONTRACT_ID, ENDPOINTS), {
      ok: true,
      vault: {
        owner: OWNER,
        heir: HEIR,
        moneyContract: MONEY,
        checkInDays: 30,
        lastCheckIn: BigInt(LAST_CHECK_IN),
        now: BigInt(NOW),
        balance: BigInt(1_250_000_001),
        closed: false,
        taken: BigInt(0),
      },
    });
    assert.equal(asked.length, 1);
    assert.equal(network.requests.length, 1, 'one request, and no other');
    const [read] = asked;
    assert.equal(read.contract, CONTRACT_ID);
    assert.equal(read.name, 'status');
    assert.deepEqual(read.args, [], 'status takes no arguments');
    assert.equal(read.source, READ_ONLY_SOURCE, 'a read is never sent from a person’s wallet');
    assert.equal(read.signatures, 0);
  });
});

test('a closed vault reads as closed, with what the heir took', async () => {
  await withNetwork(async (network) => {
    answerRead(network, statusAnswer({ closed: scBool(true), taken: scI128(BigInt(40) * XLM), balance: scI128(0) }));
    const reading = await readVault(CONTRACT_ID, ENDPOINTS);
    assert.equal(reading.ok, true);
    assert.equal(reading.vault.closed, true);
    assert.equal(reading.vault.taken, BigInt(400_000_000));
    assert.equal(reading.vault.balance, BigInt(0));
  });
});

test('every field of the answer is checked, each limit exactly on it and one past it', () => {
  const accepted = [
    [{ check_in_days: scU32(7) }, 'checkInDays', 7],
    [{ check_in_days: scU32(8) }, 'checkInDays', 8],
    [{ check_in_days: scU32(364) }, 'checkInDays', 364],
    [{ check_in_days: scU32(365) }, 'checkInDays', 365],
    [{ last_check_in: scU64(0) }, 'lastCheckIn', BigInt(0)],
    [{ last_check_in: scU64(U64_MOST) }, 'lastCheckIn', U64_MOST],
    [{ now: scU64(0) }, 'now', BigInt(0)],
    [{ now: scU64(U64_MOST) }, 'now', U64_MOST],
    [{ balance: scI128(0) }, 'balance', BigInt(0)],
    [{ balance: scI128(1) }, 'balance', BigInt(1)],
    [{ closed: scBool(true), taken: scI128(1) }, 'taken', BigInt(1)],
    // Test XLM sent straight to a closed vault stays in it: closed, and not empty.
    [{ closed: scBool(true), taken: scI128(5), balance: scI128(3) }, 'balance', BigInt(3)],
    // An owner or an heir that is a contract is a shape the contract allows; no wallet ever equals it.
    [{ owner: scAddress(MONEY) }, 'owner', MONEY],
    [{ heir: scAddress(CONTRACT_ID) }, 'heir', CONTRACT_ID],
  ];
  for (const [override, field, value] of accepted) {
    const vault = vaultFromAnswer(readNative(statusAnswer(override)));
    assert.notEqual(vault, null, JSON.stringify(Object.keys(override)));
    assert.equal(vault[field], value);
  }
  const refused = [
    { check_in_days: scU32(6) },
    { check_in_days: scU32(366) },
    { check_in_days: scU32(0) },
    // A `u64` comes back as a `bigint`, not a number: not the answer this vault gives.
    { check_in_days: scU64(30) },
    { last_check_in: scI128(-1) },
    { last_check_in: scI128(U64_MOST + BigInt(1)) },
    { last_check_in: scU32(5) },
    { now: scI128(-1) },
    { now: xdr.ScVal.scvVoid() },
    { balance: scI128(-1) },
    { balance: scU32(5) },
    { taken: scI128(-1) },
    { taken: xdr.ScVal.scvString('0') },
    // Closed exactly when the heir took something.
    { closed: scBool(true), taken: scI128(0) },
    { closed: scBool(false), taken: scI128(1) },
    { closed: scU32(0) },
    { owner: scAddress(HEIR) },
    { owner: xdr.ScVal.scvString(OWNER.toLowerCase()) },
    { owner: xdr.ScVal.scvVoid() },
    { heir: xdr.ScVal.scvString('the heir') },
    { money_contract: scAddress(STRANGER.publicKey()) },
    { money_contract: xdr.ScVal.scvVoid() },
    // A field missing, and a field this vault does not have.
    { taken: undefined },
    { now: undefined },
    { heir_may_take_from: scU64(NOW) },
  ];
  for (const override of refused) {
    assert.equal(vaultFromAnswer(readNative(statusAnswer(override))), null, JSON.stringify(Object.keys(override)));
  }
  for (const notAStruct of [null, undefined, 7, 'status', [], [statusFields()], BigInt(1)]) {
    assert.equal(vaultFromAnswer(notAStruct), null);
  }
});

test('an answer that is not this vault’s is unexpected-answer through the read too', async () => {
  for (const answer of [
    statusAnswer({ check_in_days: scU32(366) }),
    statusAnswer({ taken: undefined }),
    xdr.ScVal.scvVoid(),
    scI128(5),
    xdr.ScVal.scvVec([scAddress(OWNER), scAddress(HEIR)]),
  ]) {
    await withNetwork(async (network) => {
      answerRead(network, answer);
      assert.deepEqual(await readVault(CONTRACT_ID, ENDPOINTS), { ok: false, reason: 'unexpected-answer' });
    });
  }
});

test('a vault that no longer answers is named as such, and so is a network that cannot be reached', async () => {
  await withNetwork(async (network) => {
    // The test network was cleared: no contract is at that address now.
    answerRead(network, () => simulationError('Error(Storage, MissingValue)'));
    assert.deepEqual(await readVault(CONTRACT_ID, ENDPOINTS), { ok: false, reason: 'contract-not-found' });
  });
  await withNetwork(async (network) => {
    answerRead(network, () => Promise.reject(new TypeError('fetch failed')));
    assert.deepEqual(await readVault(CONTRACT_ID, ENDPOINTS), { ok: false, reason: 'unreachable' });
  });
  await withNetwork(async (network) => {
    // A refusal with a number travels with its number, never a made-up one.
    answerRead(network, () => simulationError('Error(Contract, #2100)'));
    assert.deepEqual(await readVault(CONTRACT_ID, ENDPOINTS), { ok: false, reason: 'call-refused', code: 2100 });
  });
  await withNetwork(async (network) => {
    for (const notAContract of [OWNER, '', CONTRACT_ID.toLowerCase(), `${CONTRACT_ID.slice(0, -1)}A`]) {
      assert.deepEqual(await readVault(notAContract, ENDPOINTS), { ok: false, reason: 'not-a-contract-address' });
    }
    assert.equal(network.requests.length, 0, 'an address that is no contract’s is refused before the network is asked');
  });
});

/* ------------------------------------------------------------------------ */
/* The heir's moment                                                        */
/* ------------------------------------------------------------------------ */

test('the heir’s moment is the last check-in plus the whole period, to the second', () => {
  const last = BigInt(LAST_CHECK_IN);
  assert.equal(heirMayTakeFrom({ lastCheckIn: last, checkInDays: 7 }), last + BigInt(604_800));
  assert.equal(heirMayTakeFrom({ lastCheckIn: last, checkInDays: 8 }), last + BigInt(691_200));
  assert.equal(heirMayTakeFrom({ lastCheckIn: last, checkInDays: 365 }), last + BigInt(31_536_000));
  assert.equal(heirMayTakeFrom({ lastCheckIn: BigInt(0), checkInDays: 7 }), BigInt(604_800));
  // Past what an ordinary number holds exactly, the sum is still exact.
  const far = BigInt('9007199254740993');
  assert.equal(heirMayTakeFrom({ lastCheckIn: far, checkInDays: 7 }), BigInt('9007199255345793'));

  // On the moment the heir may take; one second before, not yet.
  const vault = vaultFromAnswer(readNative(statusAnswer({ check_in_days: scU32(7) })));
  const moment = heirMayTakeFrom(vault);
  assert.equal(moment, BigInt(LAST_CHECK_IN + 7 * DAY));
  const timeHasCome = (now) => now >= moment;
  assert.equal(timeHasCome(moment - BigInt(1)), false);
  assert.equal(timeHasCome(moment), true);
  assert.equal(timeHasCome(moment + BigInt(1)), true);
  assert.equal(timeHasCome(vault.now), false, 'two days after the check-in, a 7-day period has not passed');
});

/* ------------------------------------------------------------------------ */
/* The contract's own numbers and bounds                                    */
/* ------------------------------------------------------------------------ */

const REFUSAL_NAMES = {
  900: 'owner-is-heir',
  901: 'days-out-of-range',
  902: 'value-is-the-vault',
  903: 'amount-not-positive',
  904: 'owner-has-too-little',
  905: 'not-enough-in-vault',
  906: 'too-early',
  907: 'nothing-to-take',
  908: 'vault-closed',
  909: 'wallet-is-the-money',
};

test('each of the vault’s refusal numbers has its name, and no other number has one', () => {
  for (const [code, name] of Object.entries(REFUSAL_NAMES)) assert.equal(vaultRefusal(Number(code)), name);
  // The test money's own "not enough left" means what 904 means.
  assert.equal(vaultRefusal(10), 'owner-has-too-little');
  for (const code of [899, 910, 0, 1, 9, 11, 100, 1000, 2100, -900, 900.5, Number.NaN, undefined]) {
    assert.equal(vaultRefusal(code), null, String(code));
  }
});

test('the library’s names and bounds are the ones in the contract’s own source', () => {
  const source = readFileSync(new URL('../contracts/vault/src/lib.rs', import.meta.url), 'utf8');
  const refusals = [...source.matchAll(/^ {4}([A-Z][A-Za-z]+) = (9\d\d),$/gm)].map(([, name, code]) => [
    Number(code),
    name.replace(/[A-Z]/g, (letter, at) => `${at === 0 ? '' : '-'}${letter.toLowerCase()}`),
  ]);
  assert.deepEqual(Object.fromEntries(refusals), REFUSAL_NAMES);
  const constant = (name) => {
    const found = new RegExp(`^const ${name}: u(?:32|64) = ([0-9_]+);$`, 'm').exec(source);
    assert.notEqual(found, null, `the contract has ${name}`);
    return Number(found[1].replaceAll('_', ''));
  };
  assert.deepEqual({ ...CHECK_IN_DAYS }, { least: constant('LEAST_DAYS'), most: constant('MOST_DAYS') });
  assert.deepEqual({ ...CHECK_IN_DAYS }, { least: 7, most: 365 });
  assert.equal(heirMayTakeFrom({ lastCheckIn: BigInt(0), checkInDays: 1 }), BigInt(constant('SECONDS_IN_A_DAY')));
});

/* ------------------------------------------------------------------------ */
/* Preparing a change                                                       */
/* ------------------------------------------------------------------------ */

/** Answers the wallet's lookup and a successful simulation, recording what was simulated. */
function answerPrepare(network, { wallet = WALLET, signatureEntries, simulate } = {}) {
  const simulated = [];
  network.rpc('getLedgerEntries', () => ledgerEntriesForAccount(wallet));
  network.rpc('simulateTransaction', (params) => {
    const transaction = readBack(params.transaction);
    simulated.push(transaction);
    if (simulate !== undefined) return simulate();
    const { name, args } = invocationOf(transaction);
    const entries = signatureEntries === undefined ? [sourceAccountSignatureEntry(CONTRACT_ID, name, args)] : signatureEntries(name, args);
    return simulationSuccess(xdr.ScVal.scvVoid(), { authEntries: entries });
  });
  return simulated;
}

/** The owner's four changes and the heir's one: each with the wallet that signs, the call and its arguments. */
const CHANGES = [
  {
    label: 'put in',
    signer: WALLET,
    prepare: () => prepareDeposit(CONTRACT_ID, OWNER, BigInt(25) * XLM + BigInt(1), ENDPOINTS),
    run: (onStage) => depositToVault(CONTRACT_ID, OWNER, BigInt(25) * XLM + BigInt(1), onStage, ENDPOINTS),
    call: 'deposit',
    args: [scI128(250_000_001)],
  },
  {
    label: 'take out',
    signer: WALLET,
    prepare: () => prepareWithdraw(CONTRACT_ID, OWNER, BigInt('1000000000000'), ENDPOINTS),
    run: (onStage) => withdrawFromVault(CONTRACT_ID, OWNER, BigInt('1000000000000'), onStage, ENDPOINTS),
    call: 'withdraw',
    args: [scI128('1000000000000')],
  },
  {
    label: 'I am here',
    signer: WALLET,
    prepare: () => prepareCheckIn(CONTRACT_ID, OWNER, ENDPOINTS),
    run: (onStage) => checkIn(CONTRACT_ID, OWNER, onStage, ENDPOINTS),
    call: 'check_in',
    args: [],
  },
  {
    label: 'change the period',
    signer: WALLET,
    prepare: () => prepareSetCheckInDays(CONTRACT_ID, OWNER, 90, ENDPOINTS),
    run: (onStage) => setCheckInDays(CONTRACT_ID, OWNER, 90, onStage, ENDPOINTS),
    call: 'set_check_in_days',
    args: [nativeToScVal(BigInt(90), { type: 'u32' })],
  },
  {
    label: 'the heir takes',
    signer: FRIEND,
    prepare: () => prepareClaim(CONTRACT_ID, HEIR, ENDPOINTS),
    run: (onStage) => claimVault(CONTRACT_ID, HEIR, onStage, ENDPOINTS),
    call: 'claim',
    args: [],
  },
];

test('each change carries its own call and arguments, prepared for the wallet that signs', async () => {
  for (const { label, signer, prepare, call, args } of CHANGES) {
    await withNetwork(async (network) => {
      const simulated = answerPrepare(network, { wallet: signer });
      const prepared = await prepare();
      assert.equal(prepared.ok, true, `${label}: ${JSON.stringify(prepared)}`);
      assert.equal(simulated.length, 1, label);
      assert.equal(simulated[0].source, signer.publicKey(), label);
      const change = readBack(prepared.xdr);
      assert.equal(change.source, signer.publicKey(), `${label}: the wallet that sends it signs and pays the small fee`);
      assert.equal(change.signatures.length, 0, `${label}: nothing is signed here`);
      const sent = invocationOf(change);
      assert.equal(sent.contract, CONTRACT_ID, label);
      assert.equal(sent.name, call, label);
      // No argument names who acts: the contract knows its owner and its heir.
      assert.deepEqual(xdrOf(sent.args), xdrOf(args), label);
    });
  }
});

test('a period that is no whole number of days is refused before the network is asked', async () => {
  await withNetwork(async (network) => {
    for (const days of [7.5, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 32, '30', null, undefined]) {
      assert.deepEqual(await prepareSetCheckInDays(CONTRACT_ID, OWNER, days, ENDPOINTS), { ok: false, reason: 'invalid-value' }, String(days));
    }
    assert.equal(network.requests.length, 0);
  });
  // Whole numbers go to the contract, which keeps the bounds itself: 6 and 366 come back as its 901.
  for (const days of [6, 366, 0]) {
    await withNetwork(async (network) => {
      const simulated = answerPrepare(network, { simulate: () => simulationError('Error(Contract, #901)') });
      assert.deepEqual(await prepareSetCheckInDays(CONTRACT_ID, OWNER, days, ENDPOINTS), { ok: false, reason: 'call-refused', code: 901 });
      assert.deepEqual(xdrOf(invocationOf(simulated[0]).args), xdrOf([nativeToScVal(BigInt(days), { type: 'u32' })]));
    });
  }
  for (const days of [7, 365]) {
    await withNetwork(async (network) => {
      answerPrepare(network);
      assert.equal((await prepareSetCheckInDays(CONTRACT_ID, OWNER, days, ENDPOINTS)).ok, true, String(days));
    });
  }
});

test('an amount that is no whole number of stroops is refused before the network is asked', async () => {
  await withNetwork(async (network) => {
    for (const amount of [1.5, 25, '2.5', null, undefined]) {
      assert.deepEqual(await prepareDeposit(CONTRACT_ID, OWNER, amount, ENDPOINTS), { ok: false, reason: 'invalid-value' }, String(amount));
      assert.deepEqual(await prepareWithdraw(CONTRACT_ID, OWNER, amount, ENDPOINTS), { ok: false, reason: 'invalid-value' }, String(amount));
    }
    assert.equal(network.requests.length, 0);
  });
});

test('the vault’s refusals come back with their number, before anything is signed', async () => {
  for (const code of [903, 904, 905, 906, 907, 908, 10]) {
    for (const { label, signer, prepare } of CHANGES) {
      await withNetwork(async (network) => {
        answerPrepare(network, { wallet: signer, simulate: () => simulationError(`Error(Contract, #${code})`) });
        assert.deepEqual(await prepare(), { ok: false, reason: 'call-refused', code }, `${label} ${code}`);
        assert.ok(!network.requests.some((request) => request.json.method === 'sendTransaction'), 'nothing was sent');
      });
    }
  }
});

test('a change on a vault whose record needs restoring is contract-archived, before anything is signed', async () => {
  const restore = { restorePreamble: { minResourceFee: '1000', transactionData: sorobanData('1000').toXDR('base64') } };
  for (const { label, signer, prepare } of CHANGES) {
    await withNetwork(async (network) => {
      answerPrepare(network, { wallet: signer, simulate: () => ({ ...simulationSuccess(xdr.ScVal.scvVoid()), ...restore }) });
      assert.deepEqual(await prepare(), { ok: false, reason: 'contract-archived' }, label);
    });
  }
});

/** An entry asking `address` itself to sign `name`, as the network gives one when another wallet must sign. */
function addressSignatureEntry(address, name, args) {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(address).toScAddress(),
        nonce: new xdr.Int64(7),
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: sourceAccountSignatureEntry(CONTRACT_ID, name, args).rootInvocation(),
  });
}

test('an owner’s change from another wallet, and a take from a wallet that is not the heir’s, need another signature: the wallet is never asked', async () => {
  // The contract asks its owner to sign each owner change, whoever sends it.
  const ownerMustSign = (name, args) => [addressSignatureEntry(OWNER, name, args)];
  const stranger = STRANGER.publicKey();
  for (const [label, prepare, run] of [
    ['put in', () => prepareDeposit(CONTRACT_ID, stranger, XLM, ENDPOINTS), (onStage) => depositToVault(CONTRACT_ID, stranger, XLM, onStage, ENDPOINTS)],
    ['take out', () => prepareWithdraw(CONTRACT_ID, stranger, XLM, ENDPOINTS), (onStage) => withdrawFromVault(CONTRACT_ID, stranger, XLM, onStage, ENDPOINTS)],
    ['I am here', () => prepareCheckIn(CONTRACT_ID, stranger, ENDPOINTS), (onStage) => checkIn(CONTRACT_ID, stranger, onStage, ENDPOINTS)],
    ['change the period', () => prepareSetCheckInDays(CONTRACT_ID, stranger, 30, ENDPOINTS), (onStage) => setCheckInDays(CONTRACT_ID, stranger, 30, onStage, ENDPOINTS)],
  ]) {
    await withNetwork(async (network) => {
      answerPrepare(network, { wallet: STRANGER, signatureEntries: ownerMustSign });
      assert.deepEqual(await prepare(), { ok: false, reason: 'needs-another-signature' }, label);
    });
    await withNetwork(async (network) => {
      answerPrepare(network, { wallet: STRANGER, signatureEntries: ownerMustSign });
      const stages = [];
      assert.deepEqual(await run((stage) => stages.push(stage)), { ok: false, reason: 'needs-another-signature', hash: null }, label);
      assert.deepEqual(stages, ['preparing'], `${label}: the wallet was never asked to approve`);
      assert.deepEqual(network.requests.map((request) => request.json.method), ['getLedgerEntries', 'simulateTransaction'], label);
    });
  }
  // The contract asks its heir to sign the take: from the owner's wallet, that is another wallet's signature.
  const heirMustSign = (name, args) => [addressSignatureEntry(HEIR, name, args)];
  await withNetwork(async (network) => {
    answerPrepare(network, { signatureEntries: heirMustSign });
    assert.deepEqual(await prepareClaim(CONTRACT_ID, OWNER, ENDPOINTS), { ok: false, reason: 'needs-another-signature' });
  });
  await withNetwork(async (network) => {
    answerPrepare(network, { signatureEntries: heirMustSign });
    const stages = [];
    assert.deepEqual(await claimVault(CONTRACT_ID, OWNER, (stage) => stages.push(stage), ENDPOINTS), {
      ok: false,
      reason: 'needs-another-signature',
      hash: null,
    });
    assert.deepEqual(stages, ['preparing']);
  });
});

test('a wallet that is no wallet’s address is refused before the network is asked', async () => {
  await withNetwork(async (network) => {
    for (const wallet of [CONTRACT_ID, OWNER.toLowerCase(), '', `${OWNER.slice(0, -1)}A`]) {
      for (const prepare of [
        () => prepareDeposit(CONTRACT_ID, wallet, XLM, ENDPOINTS),
        () => prepareWithdraw(CONTRACT_ID, wallet, XLM, ENDPOINTS),
        () => prepareCheckIn(CONTRACT_ID, wallet, ENDPOINTS),
        () => prepareSetCheckInDays(CONTRACT_ID, wallet, 30, ENDPOINTS),
        () => prepareClaim(CONTRACT_ID, wallet, ENDPOINTS),
      ]) {
        assert.deepEqual(await prepare(), { ok: false, reason: 'invalid-address' });
      }
    }
    assert.equal(network.requests.length, 0);
  });
});

/* ------------------------------------------------------------------------ */
/* Signing and sending                                                      */
/* ------------------------------------------------------------------------ */

test('a prepared change waits for the wallet, and without one nothing is sent', async () => {
  // These checks run in Node, where no Varial can be: the wallet step answers that, and nothing goes out.
  for (const { label, signer, run } of CHANGES) {
    await withNetwork(async (network) => {
      answerPrepare(network, { wallet: signer });
      const stages = [];
      assert.deepEqual(await run((stage) => stages.push(stage)), { ok: false, reason: 'wallet-missing', hash: null }, label);
      assert.deepEqual(stages, ['preparing', 'approving'], label);
      assert.ok(!network.requests.some((request) => request.json.method === 'sendTransaction'), `${label}: nothing was sent`);
    });
  }
  // The steps are optional: a change with nobody listening ends the same way.
  await withNetwork(async (network) => {
    answerPrepare(network);
    assert.deepEqual(await checkIn(CONTRACT_ID, OWNER, undefined, ENDPOINTS), { ok: false, reason: 'wallet-missing', hash: null });
  });
});

/** The heir's take prepared against the stand-in and signed by the heir's wallet, for the test network. */
async function signedClaim() {
  const setup = installFakeNetwork();
  try {
    answerPrepare(setup, { wallet: FRIEND });
    const prepared = await prepareClaim(CONTRACT_ID, HEIR, ENDPOINTS);
    assert.equal(prepared.ok, true);
    return { signedXdr: signAs(FRIEND, prepared.xdr), hash: readBack(prepared.xdr).hash().toString('hex') };
  } finally {
    setup.restore();
  }
}

test('a signed change is sent once and confirmed, and keeps its reference only where it is or may be on the network', async () => {
  const { signedXdr, hash } = await signedClaim();
  await withNetwork(async (network) => {
    const sent = [];
    network.rpc('sendTransaction', (params) => {
      sent.push(params.transaction);
      return sendAnswer('PENDING', hash);
    });
    const answers = ['NOT_FOUND', 'SUCCESS'];
    network.rpc('getTransaction', () => transactionAnswer(answers.shift(), hash));
    assert.deepEqual(await sendSignedVaultChange(signedXdr, ENDPOINTS), { ok: true, hash });
    assert.deepEqual(sent, [signedXdr], 'sent once, exactly as the wallet signed it');
  });
  await withNetwork(async (network) => {
    // Refused on the network with the vault's number (the owner checked in a moment before): on the explorer too.
    network.rpc('sendTransaction', () => sendAnswer('PENDING', hash));
    network.rpc('getTransaction', () =>
      transactionAnswer('FAILED', hash, { diagnosticEventsXdr: [diagnosticContractError(906).toXDR('base64')] }),
    );
    const change = await sendSignedVaultChange(signedXdr, ENDPOINTS);
    assert.deepEqual(change, { ok: false, reason: 'call-refused', code: 906, hash });
    assert.equal(vaultRefusal(change.code), 'too-early');
  });
  await withNetwork(async (network) => {
    // Never confirmed within the wait: it may still go through, so it keeps its reference.
    network.rpc('sendTransaction', () => sendAnswer('PENDING', hash));
    network.rpc('getTransaction', () => transactionAnswer('NOT_FOUND', hash));
    assert.deepEqual(await sendSignedVaultChange(signedXdr, ENDPOINTS), { ok: false, reason: 'still-pending', hash });
  });
  await withNetwork(async (network) => {
    // The network did not take it: nothing to see on the explorer.
    network.rpc('sendTransaction', () => sendAnswer('TRY_AGAIN_LATER', hash));
    assert.deepEqual(await sendSignedVaultChange(signedXdr, ENDPOINTS), { ok: false, reason: 'busy', hash: null });
  });
  await withNetwork(async (network) => {
    // The send itself got no answer: the network may have taken it, so it is never called "not sent".
    // It keeps its reference, and the page says to wait before trying again.
    network.rpc('sendTransaction', () => Promise.reject(new TypeError('fetch failed')));
    assert.deepEqual(await sendSignedVaultChange(signedXdr, ENDPOINTS), { ok: false, reason: 'still-pending', hash });
  });
  await withNetwork(async (network) => {
    // Refused at the door with the vault's number (the heir took it a moment before): it never got in, so no reference.
    network.rpc('sendTransaction', () => sendAnswer('ERROR', hash, { diagnosticEventsXdr: [diagnosticContractError(908).toXDR('base64')] }));
    const change = await sendSignedVaultChange(signedXdr, ENDPOINTS);
    assert.deepEqual(change, { ok: false, reason: 'call-refused', code: 908, hash: null });
    assert.equal(vaultRefusal(change.code), 'vault-closed');
  });
  await withNetwork(async (network) => {
    // Refused on the network with the test money's own number 10: it reads as too little in the wallet.
    network.rpc('sendTransaction', () => sendAnswer('PENDING', hash));
    network.rpc('getTransaction', () =>
      transactionAnswer('FAILED', hash, { diagnosticEventsXdr: [diagnosticContractError(10).toXDR('base64')] }),
    );
    const change = await sendSignedVaultChange(signedXdr, ENDPOINTS);
    assert.deepEqual(change, { ok: false, reason: 'call-refused', code: 10, hash });
    assert.equal(vaultRefusal(change.code), 'owner-has-too-little');
  });
  await withNetwork(async (network) => {
    assert.deepEqual(await sendSignedVaultChange('', ENDPOINTS), { ok: false, reason: 'not-a-transaction', hash: null });
    assert.equal(network.requests.length, 0);
  });
});
