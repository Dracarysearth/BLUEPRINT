import {
  AMMORA_FEE_POLICY_VERSION,
  DammV2Client,
  ammConcentratedPositionManagerV3Abi,
  buildClaimFeeVaultFor,
  createAmmoraDeploymentSource,
  feeVaultAbi,
  giwaSepoliaAutoRoutePoolProfiles,
  AmmoraV4MigrationMode,
  AmmoraV4LaunchCurveClient,
  assertAmmoraV4Config,
  buildCreateAmmoraV4Config,
  buildSingleSegmentCurve,
  concentratedDepositQuote,
  getAmmoraV4ConfigAtBlock,
  parseAmmoraV4ConfigCreatedReceipt,
  ammoraLaunchFactoryV4Abi,
  classifyAmmoraV4ExactInputFill,
  giwaSepoliaAutoRoute,
  giwaSepoliaAutoRouteDeployment,
  parseAmmoraV4MigratedReceipt,
  parseAmmoraV4SwapReceipt,
  resolveAmmoraFinalizedHead,
  verifyAmmoraV4CoreAtBlock,
} from '@ammora-protocol/sdk';
import {
  encodeFunctionData,
  erc20Abi,
  isAddress,
  parseUnits,
  formatUnits,
  parseEventLogs,
  zeroAddress,
} from 'viem';
import { getPublicClient, CHAIN_ID, ammoraChain, deployment } from './ammora.js';
import { createConnectedWalletClient, getInjectedProvider } from './wallet.js';
import { isPositiveIntegerString } from './validation.js';

const launch = giwaSepoliaAutoRouteDeployment.contracts.launch;
const core = {
  launchFactory: launch.factory,
  feePolicy: launch.feePolicy,
};

function assertAddress(value, label) {
  if (!isAddress(value)) throw new Error(label + ' must be a valid EVM address.');
  return value;
}

function curveClient(client, curve) {
  return new AmmoraV4LaunchCurveClient(client, assertAddress(curve, 'Curve address'), core);
}

// Concentrated ARL pool client. The same construction is used for LP fee claims and pool swaps.
function poolClient(client, poolAddress) {
  return new DammV2Client(
    client, poolAddress, 'concentrated', launch.concentratedFactory,
    launch.concentratedPositionManager,
    {
      deploymentSource: createAmmoraDeploymentSource([deployment]),
      factoryProfiles: giwaSepoliaAutoRoutePoolProfiles,
    },
  );
}


const BLOCKED_CONFIG_HASH = '0x6048908774397e0691bb0e19f72dabb790eb0d892d6081d3622b39e7f738e667';
const SUPPORTED_QUOTE_TOKEN = '0x4200000000000000000000000000000000000006';
const SLIPPAGE_BPS = 100;
// ETH kept back for the gas of the transactions that follow a wrap.
const GAS_RESERVE_WEI = 300_000_000_000_000n;
const wethDepositAbi = [{ type: 'function', name: 'deposit', stateMutability: 'payable', inputs: [], outputs: [] }];

const sleep = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

/**
 * The public RPC is load-balanced: a node that is a block behind can fail a simulation that depends on
 * a transaction confirmed a moment earlier (an approval or a wrap). Retry before reporting a failure.
 */
async function simulateWithRetry(client, request) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await client.call(request);
    } catch (error) {
      if (attempt >= 3) throw error;
      await sleep(1500);
    }
  }
}

// Deadlines use the chain's clock, so a wrong clock on the user's device cannot expire an order.
async function chainDeadline(client) {
  const block = await client.getBlock();
  return block.timestamp + 600n;
}

function deriveConfigFromTemplate(template, saleSupply, migrationQuoteThreshold) {
  if (saleSupply <= 0n || migrationQuoteThreshold <= 0n) {
    throw new RangeError('Sale supply and quote threshold must be positive.');
  }
  if (template.config.migrationMode !== AmmoraV4MigrationMode.Concentrated) {
    throw new RangeError('This builder currently supports the documented concentrated graduation model only.');
  }
  const curve = buildSingleSegmentCurve(
    template.config.startSqrtPrice,
    saleSupply,
    migrationQuoteThreshold,
  );
  const segment = curve[0];
  if (!segment) throw new Error('SDK curve builder returned no segment.');
  const range = {
    sqrtPriceX64: segment.upperSqrtPrice,
    sqrtMinPriceX64: segment.lowerSqrtPrice,
    sqrtMaxPriceX64: segment.upperSqrtPrice * 2n,
  };
  const migrationQuoteFeeRaw = migrationQuoteThreshold * BigInt(template.config.migrationQuoteFeeBps) / 10_000n;
  const quoteAfterFee = migrationQuoteThreshold - migrationQuoteFeeRaw;
  const destination = concentratedDepositQuote(range, { quoteAmount: quoteAfterFee });
  const vesting = template.config.lockedBaseVesting;
  const lockedBaseRaw = vesting.cliffUnlockAmount + vesting.amountPerPeriod * BigInt(vesting.numberOfPeriods);
  const config = {
    ...template.config,
    totalSupply: saleSupply + destination.baseAmount + lockedBaseRaw,
    migrationQuoteThreshold,
    migrationBaseThreshold: 0n,
    postMigrationSqrtMinPrice: range.sqrtMinPriceX64,
    postMigrationSqrtMaxPrice: range.sqrtMaxPriceX64,
    postMigrationLiquidity: destination.liquidity,
  };
  assertAmmoraV4Config(config, curve);
  return {
    config,
    curve,
    economics: {
      saleAllocationRaw: saleSupply,
      grossMigrationBaseRaw: destination.baseAmount,
      grossMigrationQuoteRaw: destination.quoteAmount,
      migrationQuoteFeeRaw,
      quoteSurplusToProtocolRaw: quoteAfterFee - destination.quoteAmount,
      lockedBaseRaw,
      totalSupplyRaw: config.totalSupply,
    },
  };
}

async function readConfigTemplate(templateId) {
  const client = getPublicClient();
  const blockNumber = await resolveAmmoraFinalizedHead([client], giwaSepoliaAutoRoute.finality);
  const core = {
    configRegistry: launch.configRegistry,
    launchFactory: launch.factory,
    graduationAdapter: launch.graduationAdapter,
    feePolicy: launch.feePolicy,
  };
  await verifyAmmoraV4CoreAtBlock(client, core, blockNumber);
  const template = await getAmmoraV4ConfigAtBlock(client, launch.configRegistry, BigInt(templateId), blockNumber);
  if (!template?.config || !template.enabled) throw new Error('The selected template Config is missing or disabled.');
  if (BigInt(templateId) === 6n || BigInt(templateId) === 10n || String(template.configHash).toLowerCase() === BLOCKED_CONFIG_HASH) {
    throw new Error('GIWA Config #6 is affected and Config #10 is only a test observation; neither is accepted as a new template without separate qualification.');
  }
  if (template.config.quoteToken.toLowerCase() !== SUPPORTED_QUOTE_TOKEN) {
    throw new Error('This release only derives WETH-quoted Configs. The selected template uses another quote asset.');
  }
  if (template.config.migrationMode !== AmmoraV4MigrationMode.Concentrated) {
    throw new Error('Only the concentrated graduation template is supported by this Config Builder.');
  }
  return { client, blockNumber, template };
}

export async function previewNewConfig({ templateId, saleSupplyText, quoteThresholdText, owner }) {
  assertAddress(owner, 'Config owner');
  if (!isPositiveIntegerString(templateId)) throw new Error('Enter a positive template Config ID.');
  const { client, blockNumber, template } = await readConfigTemplate(templateId);
  const quoteDecimals = await client.readContract({
    address: template.config.quoteToken, abi: erc20Abi, functionName: 'decimals', blockNumber,
  });
  const saleSupply = parseUnits(String(saleSupplyText).trim(), template.config.tokenDecimals);
  const quoteThreshold = parseUnits(String(quoteThresholdText).trim(), quoteDecimals);
  const derived = deriveConfigFromTemplate(template, saleSupply, quoteThreshold);
  const transaction = {
    to: launch.configRegistry,
    ...buildCreateAmmoraV4Config(derived.config, derived.curve, owner),
  };
  await client.call({ account: owner, ...transaction, blockNumber });
  return {
    owner,
    templateId: String(templateId),
    templateHash: template.configHash,
    blockNumber: String(blockNumber),
    quoteDecimals,
    tokenDecimals: template.config.tokenDecimals,
    quoteSymbol: await client.readContract({
      address: template.config.quoteToken, abi: erc20Abi, functionName: 'symbol', blockNumber,
    }),
    saleSupplyText,
    quoteThresholdText,
    ...derived,
    transaction,
  };
}

export async function createNewConfig(preview, account) {
  assertAddress(account, 'Config owner');
  if (account.toLowerCase() !== preview.owner.toLowerCase()) {
    throw new Error('The connected wallet must be the reviewed Config owner. Config ownership is immutable.');
  }
  await assertLiveWallet(account);
  const { client, blockNumber, template } = await readConfigTemplate(preview.templateId);
  if (String(template.configHash).toLowerCase() !== String(preview.templateHash).toLowerCase()) {
    throw new Error('The template Config changed after preview. Review and build a new Config.');
  }
  const derived = deriveConfigFromTemplate(
    template,
    parseUnits(String(preview.saleSupplyText).trim(), preview.tokenDecimals),
    parseUnits(String(preview.quoteThresholdText).trim(), preview.quoteDecimals),
  );
  const transaction = {
    to: launch.configRegistry,
    ...buildCreateAmmoraV4Config(derived.config, derived.curve, account),
  };
  if (transaction.data !== preview.transaction.data) {
    throw new Error('The derived Config calldata differs from the reviewed preview. No transaction was submitted.');
  }
  await client.call({ account, ...transaction, blockNumber });
  await assertLiveWallet(account);
  const walletClient = createConnectedWalletClient();
  const hash = await walletClient.sendTransaction({ account, ...transaction, chain: ammoraChain });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') return { status: 'reverted', hash, blockNumber: String(receipt.blockNumber) };
  const created = parseAmmoraV4ConfigCreatedReceipt(receipt, launch.configRegistry);
  const confirmed = await getAmmoraV4ConfigAtBlock(client, launch.configRegistry, created.configId, receipt.blockNumber);
  const rebuilt = buildCreateAmmoraV4Config(confirmed.config, confirmed.segments, account);
  if (confirmed.configHash.toLowerCase() !== created.configHash.toLowerCase()
    || confirmed.identity.owner.toLowerCase() !== account.toLowerCase()
    || confirmed.identity.feeClaimer.toLowerCase() !== created.feeClaimer.toLowerCase()
    || rebuilt.data !== transaction.data) {
    throw new Error('Config creation receipt and registry storage do not match the reviewed Config. Keep the transaction hash; do not retry.');
  }
  return { status: 'confirmed', hash, blockNumber: String(receipt.blockNumber), ...created };
}

export async function discoverRecentLaunches({ spanBlocks = 100_000n, chunkSize = 10_000n } = {}) {
  const client = getPublicClient();
  const head = await resolveAmmoraFinalizedHead([client], giwaSepoliaAutoRoute.finality);
  const from = head > spanBlocks ? head - spanBlocks : 0n;
  const items = [];
  const warnings = [];

  for (let start = from; start <= head; start += chunkSize) {
    const end = start + chunkSize - 1n > head ? head : start + chunkSize - 1n;
    try {
      const logs = await client.getContractEvents({
        address: launch.factory,
        abi: ammoraLaunchFactoryV4Abi,
        eventName: 'LaunchCreated',
        fromBlock: start,
        toBlock: end,
      });
      for (const log of logs) {
        const { token, curve, creator, configId, metadataURI } = log.args;
        if (!token || !curve || !creator || log.blockNumber === null || !log.transactionHash) continue;
        items.push({
          token, curve, creator, configId: configId ?? 0n,
          blockNumber: log.blockNumber,
          transactionHash: log.transactionHash,
          metadataURI: metadataURI ?? '',
        });
      }
    } catch (error) {
      warnings.push('Block range ' + start + '–' + end + ' could not be scanned: ' + (error?.shortMessage || error?.message || 'RPC error'));
    }
  }

  const unique = [...new Map(items.map((item) => [item.curve.toLowerCase(), item])).values()]
    .sort((a, b) => a.blockNumber > b.blockNumber ? -1 : a.blockNumber < b.blockNumber ? 1 : 0)
    .slice(0, 30);

  await Promise.all(unique.map(async (item) => {
    try {
      const [name, symbol, decimals] = await Promise.all([
        client.readContract({ address: item.token, abi: erc20Abi, functionName: 'name' }),
        client.readContract({ address: item.token, abi: erc20Abi, functionName: 'symbol' }),
        client.readContract({ address: item.token, abi: erc20Abi, functionName: 'decimals' }),
      ]);
      item.name = name;
      item.symbol = symbol;
      item.decimals = decimals;
    } catch {
      item.name = 'Token';
      item.symbol = 'UNKNOWN';
      item.decimals = 18;
    }
  }));

  return { items: unique, head: String(head), warnings };
}

export async function inspectCurve(curveAddress) {
  const client = getPublicClient();
  const curve = curveClient(client, curveAddress);
  const blockNumber = await resolveAmmoraFinalizedHead([client], giwaSepoliaAutoRoute.finality);
  const launchCore = {
    configRegistry: launch.configRegistry,
    launchFactory: launch.factory,
    graduationAdapter: launch.graduationAdapter,
    feePolicy: launch.feePolicy,
  };
  await verifyAmmoraV4CoreAtBlock(client, launchCore, blockNumber);
  const [state, progress] = await Promise.all([
    curve.getStateAtBlock(blockNumber),
    curve.getMigrationProgressAtBlock(blockNumber),
  ]);

  const factoryToken = await client.readContract({
    address: launch.factory,
    abi: ammoraLaunchFactoryV4Abi,
    functionName: 'tokenForCurve',
    args: [curveAddress],
    blockNumber,
  });
  if (factoryToken === zeroAddress || factoryToken.toLowerCase() !== state.baseToken.toLowerCase()) {
    throw new Error('This address is not a curve created by the selected Ammora V4 Launch Factory.');
  }
  if (state.feePolicy.toLowerCase() !== launch.feePolicy.toLowerCase() || state.feePolicyVersion !== AMMORA_FEE_POLICY_VERSION) {
    throw new Error('The curve is bound to a different fee policy than the selected SDK deployment.');
  }

  const [baseSymbol, baseDecimals, quoteSymbol, quoteDecimals] = await Promise.all([
    client.readContract({ address: state.baseToken, abi: erc20Abi, functionName: 'symbol', blockNumber }),
    client.readContract({ address: state.baseToken, abi: erc20Abi, functionName: 'decimals', blockNumber }),
    client.readContract({ address: state.quoteToken, abi: erc20Abi, functionName: 'symbol', blockNumber }),
    client.readContract({ address: state.quoteToken, abi: erc20Abi, functionName: 'decimals', blockNumber }),
  ]);

  return {
    curveAddress,
    state,
    progress,
    blockNumber: String(blockNumber),
    baseSymbol,
    baseDecimals,
    quoteSymbol,
    quoteDecimals,
  };
}

export async function quoteCurveInput(snapshot, side, amountText) {
  const amount = String(amountText ?? '').trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(amount) || Number(amount) <= 0) {
    throw new Error('Enter a positive token amount.');
  }
  if (Number(snapshot.state.status) !== 1) {
    throw new Error('Only an Active (status 1) curve can be quoted for ordinary trading.');
  }
  const isSell = side === 'sell';
  const inputDecimals = isSell ? snapshot.baseDecimals : snapshot.quoteDecimals;
  const amountIn = parseUnits(amount, inputDecimals);
  if (amountIn <= 0n) throw new Error('The amount is below the smallest supported token unit.');

  const client = getPublicClient();
  const curve = curveClient(client, snapshot.curveAddress);
  const quote = await curve.quoteExactInputAtBlock(amountIn, isSell, BigInt(snapshot.blockNumber));
  const fill = classifyAmmoraV4ExactInputFill(quote, isSell);
  if (quote.amountIn !== amountIn || quote.amountOut <= 0n
    || (fill.kind !== 'full' && !(side === 'buy' && fill.kind === 'graduation-boundary'))) {
    throw new Error('The quote is partial, dust or otherwise non-executable. Reduce the amount and request a fresh quote.');
  }
  return {
    kind: fill.kind,
    amountIn,
    amountOut: quote.amountOut,
    amountLeft: quote.amountLeft,
    fee: quote.fee,
    inputSymbol: isSell ? snapshot.baseSymbol : snapshot.quoteSymbol,
    outputSymbol: isSell ? snapshot.quoteSymbol : snapshot.baseSymbol,
    inputDecimals,
    outputDecimals: isSell ? snapshot.quoteDecimals : snapshot.baseDecimals,
    blockNumber: snapshot.blockNumber,
  };
}

async function assertLiveWallet(account) {
  const provider = getInjectedProvider();
  if (!provider) throw new Error('Wallet provider unavailable. Reconnect before signing.');
  const [chainHex, accounts] = await Promise.all([
    provider.request({ method: 'eth_chainId' }),
    provider.request({ method: 'eth_accounts' }),
  ]);
  if (Number.parseInt(chainHex, 16) !== CHAIN_ID) throw new Error('Switch the wallet to GIWA Sepolia (91342) before signing.');
  if (!Array.isArray(accounts) || !accounts.some((item) => item.toLowerCase() === account.toLowerCase())) {
    throw new Error('The active wallet account changed. Reconnect and review the transaction again.');
  }
}

/**
 * Curve orders are planned by the SDK (`planSwapExactInput`) from a confirmed-block quote, so the
 * calldata, minimum output and approval requirements all come from the SDK rather than hand-built ABI calls.
 */
async function buildCurvePlan(client, curveAddress, blockNumber, amountIn, side, recipient) {
  const isSell = side === 'sell';
  const sdk = curveClient(client, curveAddress);
  const quote = await sdk.quoteExactInputAtBlock(amountIn, isSell, blockNumber);
  const fill = classifyAmmoraV4ExactInputFill(quote, isSell);
  if (fill.kind !== 'full') {
    throw new Error('Ordinary trades must fill completely. SDK classified this order as ' + fill.kind + '; reduce the amount and quote again.');
  }
  const plan = await sdk.planSwapExactInput({
    includedAmountIn: amountIn,
    baseForQuote: isSell,
    allowPartialFill: fill.allowPartialFill,
    slippageBps: SLIPPAGE_BPS,
    recipient,
    deadline: await chainDeadline(client),
  });
  if (plan.quote.minimumAmountOut <= 0n) throw new Error('Minimum output rounds to zero; increase the order size or do not trade.');
  return {
    quote: plan.quote,
    transaction: plan.transaction,
    approvalRequirements: plan.approvalRequirements ?? [],
    baseForQuote: isSell,
  };
}

/** Approves exactly what the SDK plan requires, one confirmed approval at a time. */
async function ensureAllowances(client, walletClient, account, requirements) {
  for (const requirement of requirements) {
    const current = await client.readContract({
      address: requirement.token, abi: erc20Abi, functionName: 'allowance', args: [account, requirement.spender],
    });
    if (current >= requirement.amount) continue;
    const approve = async (amount) => {
      await assertLiveWallet(account);
      const approvalHash = await walletClient.writeContract({
        address: requirement.token,
        abi: erc20Abi,
        functionName: 'approve',
        args: [requirement.spender, amount],
        account,
        chain: ammoraChain,
      });
      const approvalReceipt = await client.waitForTransactionReceipt({ hash: approvalHash });
      if (approvalReceipt.status !== 'success') throw new Error('Token approval reverted. The swap was not submitted.');
    };
    if (requirement.resetToZero && current > 0n) await approve(0n);
    await approve(requirement.amount);
  }
}

/**
 * Curve buys spend WETH. Testnet faucets hand out plain ETH, so when the wallet holds less WETH than the
 * order needs, the missing amount is wrapped first through a separate, clearly labelled wallet transaction.
 */
async function ensureWethBalance(client, walletClient, account, token, amountIn) {
  if (String(token).toLowerCase() !== SUPPORTED_QUOTE_TOKEN) return null;
  const balance = await client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [account] });
  if (balance >= amountIn) return null;
  const shortfall = amountIn - balance;
  const ethBalance = await client.getBalance({ address: account });
  if (shortfall + GAS_RESERVE_WEI > ethBalance) {
    throw new Error('Not enough WETH or ETH. This order needs ' + formatUnits(shortfall, 18) + ' more WETH, which is wrapped from ETH together with a small gas reserve. Available ETH: ' + formatUnits(ethBalance, 18) + '.');
  }
  await assertLiveWallet(account);
  const hash = await walletClient.sendTransaction({
    account,
    to: token,
    data: encodeFunctionData({ abi: wethDepositAbi, functionName: 'deposit' }),
    value: shortfall,
    chain: ammoraChain,
  });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error('Wrapping ETH into WETH reverted. The swap was not submitted.');
  return { amount: shortfall, hash };
}

async function getReviewedCurveSnapshot(client, curveAddress) {
  const blockNumber = await resolveAmmoraFinalizedHead([client], giwaSepoliaAutoRoute.finality);
  const core = {
    configRegistry: launch.configRegistry,
    launchFactory: launch.factory,
    graduationAdapter: launch.graduationAdapter,
    feePolicy: launch.feePolicy,
  };
  await verifyAmmoraV4CoreAtBlock(client, core, blockNumber);
  const sdk = curveClient(client, curveAddress);
  const state = await sdk.getStateAtBlock(blockNumber);
  const factoryToken = await client.readContract({
    address: launch.factory,
    abi: ammoraLaunchFactoryV4Abi,
    functionName: 'tokenForCurve',
    args: [curveAddress],
    blockNumber,
  });
  if (factoryToken === zeroAddress || factoryToken.toLowerCase() !== state.baseToken.toLowerCase()
    || state.feePolicy.toLowerCase() !== launch.feePolicy.toLowerCase()
    || state.feePolicyVersion !== AMMORA_FEE_POLICY_VERSION) {
    throw new Error('Curve provenance, V4 factory binding or immutable fee-policy version failed at the reviewed block.');
  }
  return { blockNumber, state, sdk };
}

export async function executeCurveSwap(snapshot, side, amountText, account) {
  assertAddress(account, 'Wallet address');
  await assertLiveWallet(account);
  const client = getPublicClient();
  const inputDecimals = side === 'sell' ? snapshot.baseDecimals : snapshot.quoteDecimals;
  const amountIn = parseUnits(String(amountText).trim(), inputDecimals);
  if (amountIn <= 0n) throw new Error('Trade amount must be positive.');

  let reviewed = await getReviewedCurveSnapshot(client, snapshot.curveAddress);
  if (Number(reviewed.state.status) !== 1) throw new Error('The curve is no longer Active. Refresh its state before trading.');
  let plan = await buildCurvePlan(client, snapshot.curveAddress, reviewed.blockNumber, amountIn, side, account);

  const walletClient = createConnectedWalletClient();
  const inputToken = side === 'sell' ? reviewed.state.baseToken : reviewed.state.quoteToken;
  const wrapped = side === 'buy' ? await ensureWethBalance(client, walletClient, account, inputToken, amountIn) : null;
  await ensureAllowances(client, walletClient, account, plan.approvalRequirements);

  // Re-read a new confirmed snapshot after any wrap or approval; never sign stale calldata.
  reviewed = await getReviewedCurveSnapshot(client, snapshot.curveAddress);
  if (Number(reviewed.state.status) !== 1) throw new Error('Curve state changed during approval. No swap was submitted.');
  plan = await buildCurvePlan(client, snapshot.curveAddress, reviewed.blockNumber, amountIn, side, account);
  for (const requirement of plan.approvalRequirements) {
    const current = await client.readContract({
      address: requirement.token, abi: erc20Abi, functionName: 'allowance', args: [account, requirement.spender],
    });
    if (current < requirement.amount) throw new Error('Required allowance is no longer available. Review and approve again.');
  }

  await assertLiveWallet(account);
  const request = { account, to: plan.transaction.to, data: plan.transaction.data, value: plan.transaction.value ?? 0n };
  await simulateWithRetry(client, request);
  const hash = await walletClient.sendTransaction({ ...request, chain: ammoraChain });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') return { status: 'reverted', hash, blockNumber: String(receipt.blockNumber) };

  const parsed = parseAmmoraV4SwapReceipt(receipt, snapshot.curveAddress, {
    trader: account,
    recipient: account,
    baseForQuote: plan.baseForQuote,
    requestedAmountIn: amountIn,
    minimumAmountOut: plan.quote.minimumAmountOut,
  });
  return {
    status: 'confirmed',
    hash,
    blockNumber: String(receipt.blockNumber),
    amountIn: parsed.consumedAmountIn.toString(),
    amountOut: parsed.amountOut.toString(),
    amountLeft: parsed.amountLeft.toString(),
    fee: parsed.fee.toString(),
    wrapped: wrapped ? wrapped.amount.toString() : null,
    outputSymbol: side === 'sell' ? snapshot.quoteSymbol : snapshot.baseSymbol,
    outputDecimals: side === 'sell' ? snapshot.quoteDecimals : snapshot.baseDecimals,
  };
}


export async function executeFinalCurveFill(snapshot, amountText, account) {
  assertAddress(account, 'Wallet address');
  await assertLiveWallet(account);
  const client = getPublicClient();
  const inputDecimals = snapshot.quoteDecimals;
  const amountIn = parseUnits(String(amountText).trim(), inputDecimals);
  if (amountIn <= 0n) throw new Error('Final-fill maximum input must be positive.');

  const makePlan = async () => {
    const reviewed = await getReviewedCurveSnapshot(client, snapshot.curveAddress);
    if (Number(reviewed.state.status) !== 1) throw new Error('Curve is no longer Active; inspect its latest state before attempting final fill.');
    const quote = await reviewed.sdk.quoteExactInputAtBlock(amountIn, false, reviewed.blockNumber);
    const fill = classifyAmmoraV4ExactInputFill(quote, false);
    if (fill.kind !== 'graduation-boundary' || quote.amountOut <= 0n) {
      throw new Error('This order does not reach the Graduation boundary. No final-fill transaction was prepared.');
    }
    const plan = await reviewed.sdk.planSwapExactInput({
      includedAmountIn: amountIn,
      baseForQuote: false,
      allowPartialFill: fill.allowPartialFill,
      slippageBps: SLIPPAGE_BPS,
      recipient: account,
      deadline: await chainDeadline(client),
    });
    if (plan.quote.minimumAmountOut <= 0n) throw new Error('Minimum output rounds to zero.');
    return { reviewed, plan };
  };

  let { reviewed, plan } = await makePlan();
  const walletClient = createConnectedWalletClient(account);
  await ensureWethBalance(client, walletClient, account, reviewed.state.quoteToken, amountIn);
  await ensureAllowances(client, walletClient, account, plan.approvalRequirements);

  // Approval is a separate transaction. Re-select the confirmed state and re-quote the boundary.
  ({ reviewed, plan } = await makePlan());
  for (const requirement of plan.approvalRequirements) {
    const current = await client.readContract({
      address: requirement.token, abi: erc20Abi, functionName: 'allowance', args: [account, requirement.spender],
    });
    if (current < requirement.amount) throw new Error('Final-fill allowance is insufficient after approval.');
  }
  await assertLiveWallet(account);
  const request = { account, to: plan.transaction.to, data: plan.transaction.data, value: plan.transaction.value ?? 0n };
  await simulateWithRetry(client, request);
  const hash = await walletClient.sendTransaction({ ...request, chain: ammoraChain });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') return { status: 'reverted', hash, blockNumber: String(receipt.blockNumber) };
  const parsed = parseAmmoraV4SwapReceipt(receipt, snapshot.curveAddress, {
    trader: account,
    recipient: account,
    baseForQuote: false,
    requestedAmountIn: amountIn,
    minimumAmountOut: plan.quote.minimumAmountOut,
  });
  const confirmedHead = await resolveAmmoraFinalizedHead([client], giwaSepoliaAutoRoute.finality);
  if (confirmedHead < receipt.blockNumber) {
    return {
      status: 'confirmed_unreconciled',
      hash,
      blockNumber: String(receipt.blockNumber),
      consumedAmountIn: parsed.consumedAmountIn.toString(),
      amountOut: parsed.amountOut.toString(),
      amountLeft: parsed.amountLeft.toString(),
      fee: parsed.fee.toString(),
      quoteDecimals: snapshot.quoteDecimals,
      quoteSymbol: snapshot.quoteSymbol,
      baseDecimals: snapshot.baseDecimals,
      baseSymbol: snapshot.baseSymbol,
      message: 'Final-fill receipt succeeded but is not yet inside the SDK confirmation window. Keep this hash; do not repeat the final fill.',
    };
  }
  const refreshed = await inspectCurve(snapshot.curveAddress);
  if (Number(refreshed.state.status) !== 2 && Number(refreshed.state.status) !== 3) {
    throw new Error('Final-fill receipt and confirmed curve status do not agree. Keep the transaction hash for manual reconciliation.');
  }
  return {
    status: 'confirmed',
    hash,
    blockNumber: String(receipt.blockNumber),
    consumedAmountIn: parsed.consumedAmountIn.toString(),
    amountOut: parsed.amountOut.toString(),
    amountLeft: parsed.amountLeft.toString(),
    fee: parsed.fee.toString(),
    quoteDecimals: snapshot.quoteDecimals,
    quoteSymbol: snapshot.quoteSymbol,
    baseDecimals: snapshot.baseDecimals,
    baseSymbol: snapshot.baseSymbol,
    curveStatus: Number(refreshed.state.status),
  };
}

export async function executeCurveMigration(snapshot, account) {
  assertAddress(account, 'Wallet address');
  await assertLiveWallet(account);
  const client = getPublicClient();
  const reviewed = await getReviewedCurveSnapshot(client, snapshot.curveAddress);
  const { state, blockNumber } = reviewed;

  if (Number(state.status) === 3 && state.canonicalPool !== zeroAddress) {
    return { status: 'already_migrated', canonicalPool: state.canonicalPool };
  }
  if (Number(state.status) !== 2) {
    throw new Error('Migration requires ReadyToMigrate (status 2). The app will not submit a final fill automatically.');
  }

  const plan = await reviewed.sdk.planMigrateAtBlock(blockNumber);
  await client.call({ account, to: plan.transaction.to, data: plan.transaction.data, blockNumber });
  await assertLiveWallet(account);
  const walletClient = createConnectedWalletClient();
  const hash = await walletClient.sendTransaction({
    account,
    to: plan.transaction.to,
    data: plan.transaction.data,
    chain: ammoraChain,
  });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') return { status: 'reverted', hash, blockNumber: String(receipt.blockNumber) };

  const confirmedHead = await resolveAmmoraFinalizedHead([client], giwaSepoliaAutoRoute.finality);
  if (confirmedHead < receipt.blockNumber) {
    return {
      status: 'confirmed_unreconciled',
      hash,
      blockNumber: String(receipt.blockNumber),
      message: 'Migration receipt succeeded but is not yet inside the SDK confirmation window. Keep this hash and reconcile; do not submit migration again.',
    };
  }
  const migratedState = await reviewed.sdk.getStateAtBlock(receipt.blockNumber);
  const migratedEvent = parseAmmoraV4MigratedReceipt(receipt, snapshot.curveAddress);
  if (Number(migratedState.status) !== 3 || migratedState.canonicalPool.toLowerCase() !== migratedEvent.canonicalPool.toLowerCase()) {
    throw new Error('Migration receipt event and confirmed curve state do not agree. Keep the transaction hash for manual reconciliation.');
  }
  return {
    status: 'confirmed',
    hash,
    blockNumber: String(receipt.blockNumber),
    canonicalPool: migratedEvent.canonicalPool,
    asOfBlock: String(confirmedHead),
  };
}


function poolErrorMessage(error) {
  const text = String(error?.message ?? error);
  if (/PriceRangeViolation/i.test(text)) return 'The pool has no liquidity left on this side of its price range.';
  if (/InsufficientLiquidity|ZeroLiquidity/i.test(text)) return 'The pool does not have enough liquidity for this amount.';
  return error?.shortMessage || text.split('\n')[0];
}

/**
 * ARL pool swaps are planned by the SDK's concentrated-pool client (`planSwapExactInput`). A plan only
 * describes the call, so a quote works even when the wallet does not yet hold the input token.
 */
async function planPoolSwap(client, pool, tokenIn, amountIn, recipient) {
  let plan;
  try {
    plan = await pool.planSwapExactInput({
      tokenIn,
      amountIn,
      slippageBps: SLIPPAGE_BPS,
      recipient,
      deadline: await chainDeadline(client),
    });
  } catch (error) {
    throw new Error(poolErrorMessage(error));
  }
  if (plan.quote.minimumAmountOut <= 0n) throw new Error('Minimum output rounds to zero; increase the order size or do not trade.');
  return plan;
}

function poolSwapContext(snapshot, side, amountText) {
  if (Number(snapshot.state.status) !== 3 || snapshot.state.canonicalPool === zeroAddress) {
    throw new Error('The selected curve has no confirmed canonical ARL pool.');
  }
  const isSell = side === 'sell';
  const inputDecimals = isSell ? snapshot.baseDecimals : snapshot.quoteDecimals;
  const amountIn = parseUnits(String(amountText).trim(), inputDecimals);
  if (amountIn <= 0n) throw new Error('Trade amount must be positive.');
  return {
    isSell,
    amountIn,
    inputDecimals,
    tokenIn: isSell ? snapshot.state.baseToken : snapshot.state.quoteToken,
    tokenOut: isSell ? snapshot.state.quoteToken : snapshot.state.baseToken,
    inputSymbol: isSell ? snapshot.baseSymbol : snapshot.quoteSymbol,
    outputSymbol: isSell ? snapshot.quoteSymbol : snapshot.baseSymbol,
    outputDecimals: isSell ? snapshot.quoteDecimals : snapshot.baseDecimals,
  };
}

export async function quoteGraduatedPool(snapshot, side, amountText, account) {
  assertAddress(account, 'Wallet address');
  const context = poolSwapContext(snapshot, side, amountText);
  const client = getPublicClient();
  const pool = poolClient(client, snapshot.state.canonicalPool);
  const plan = await planPoolSwap(client, pool, context.tokenIn, context.amountIn, account);
  return {
    amountIn: context.amountIn,
    inputDecimals: context.inputDecimals,
    inputSymbol: context.inputSymbol,
    expectedAmountOut: plan.quote.amountOut,
    minimumAmountOut: plan.quote.minimumAmountOut,
    outputSymbol: context.outputSymbol,
    outputDecimals: context.outputDecimals,
    quoteBlockNumber: String(await client.getBlockNumber()),
    approvalCount: (plan.approvalRequirements ?? []).length,
  };
}

export async function executeGraduatedPoolSwap(snapshot, side, amountText, account) {
  assertAddress(account, 'Wallet address');
  await assertLiveWallet(account);
  const fresh = await inspectCurve(snapshot.curveAddress);
  if (Number(fresh.state.status) !== 3 || fresh.state.canonicalPool.toLowerCase() !== snapshot.state.canonicalPool.toLowerCase()) {
    throw new Error('The curve or canonical pool changed after review. Inspect the curve again.');
  }
  const context = poolSwapContext(fresh, side, amountText);
  const client = getPublicClient();
  const walletClient = createConnectedWalletClient(account);
  const pool = poolClient(client, fresh.state.canonicalPool);

  // Plan first: if the pool cannot fill the order, fail before any wrap or approval prompt.
  let plan = await planPoolSwap(client, pool, context.tokenIn, context.amountIn, account);
  if (!context.isSell) await ensureWethBalance(client, walletClient, account, context.tokenIn, context.amountIn);
  await ensureAllowances(client, walletClient, account, plan.approvalRequirements ?? []);

  // Re-plan against fresh state after any wrap or approval; never sign stale calldata.
  plan = await planPoolSwap(client, pool, context.tokenIn, context.amountIn, account);
  for (const requirement of plan.approvalRequirements ?? []) {
    const current = await client.readContract({
      address: requirement.token, abi: erc20Abi, functionName: 'allowance', args: [account, requirement.spender],
    });
    if (current < requirement.amount) throw new Error('Required allowance is no longer available. Review and approve again.');
  }

  await assertLiveWallet(account);
  const request = { account, to: plan.transaction.to, data: plan.transaction.data, value: plan.transaction.value ?? 0n };
  await simulateWithRetry(client, request);
  const hash = await walletClient.sendTransaction({ ...request, chain: ammoraChain });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error('The pool swap transaction reverted. Transaction ' + hash);

  const transfers = parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: receipt.logs, strict: false })
    .filter((log) => log.address.toLowerCase() === context.tokenOut.toLowerCase()
      && log.args.to?.toLowerCase() === account.toLowerCase());
  const received = transfers.reduce((sum, log) => sum + log.args.value, 0n);
  if (received <= 0n) {
    throw new Error('The swap receipt shows no output transfer to your wallet. Keep the transaction hash for review: ' + hash);
  }
  return {
    status: 'confirmed',
    hash,
    amountReceived: received.toString(),
    expectedAmountOut: plan.quote.amountOut.toString(),
    outputSymbol: context.outputSymbol,
    outputDecimals: context.outputDecimals,
  };
}

export async function readFeeVaultClaimable(tokenAddress, beneficiary) {
  assertAddress(tokenAddress, 'Fee token');
  assertAddress(beneficiary, 'Fee beneficiary');
  const client = getPublicClient();
  const blockNumber = await resolveAmmoraFinalizedHead([client], giwaSepoliaAutoRoute.finality);
  await verifyAmmoraV4CoreAtBlock(client, {
    configRegistry: launch.configRegistry,
    launchFactory: launch.factory,
    graduationAdapter: launch.graduationAdapter,
    feePolicy: launch.feePolicy,
  }, blockNumber);
  const feeVault = await client.readContract({
    address: launch.factory, abi: ammoraLaunchFactoryV4Abi, functionName: 'feeVault', blockNumber,
  });
  const [claimable, symbol, decimals] = await Promise.all([
    client.readContract({ address: feeVault, abi: feeVaultAbi, functionName: 'claimable', args: [tokenAddress, beneficiary], blockNumber }),
    client.readContract({ address: tokenAddress, abi: erc20Abi, functionName: 'symbol', blockNumber }),
    client.readContract({ address: tokenAddress, abi: erc20Abi, functionName: 'decimals', blockNumber }),
  ]);
  return { feeVault, claimable, symbol, decimals, blockNumber: String(blockNumber) };
}

export async function claimFeeVault(tokenAddress, account) {
  assertAddress(account, 'Fee beneficiary');
  await assertLiveWallet(account);
  const info = await readFeeVaultClaimable(tokenAddress, account);
  if (info.claimable <= 0n) throw new Error('No claimable balance is available for this fee token and wallet.');
  const client = getPublicClient();
  const currentClaimable = await client.readContract({
    address: info.feeVault, abi: feeVaultAbi, functionName: 'claimable', args: [tokenAddress, account],
  });
  if (currentClaimable <= 0n) throw new Error('The claimable balance was already consumed. Refresh before trying again.');
  const transaction = buildClaimFeeVaultFor(tokenAddress, account, account);
  await client.call({ account, to: info.feeVault, data: transaction.data });
  await assertLiveWallet(account);
  const walletClient = createConnectedWalletClient(account);
  const hash = await walletClient.sendTransaction({
    account, to: info.feeVault, data: transaction.data, chain: ammoraChain,
  });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') return { status: 'reverted', hash };
  const transfers = parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: receipt.logs, strict: false })
    .filter((log) => log.address.toLowerCase() === tokenAddress.toLowerCase()
      && log.args.from?.toLowerCase() === info.feeVault.toLowerCase()
      && log.args.to?.toLowerCase() === account.toLowerCase());
  const paid = transfers.reduce((sum, log) => sum + log.args.value, 0n);
  const remaining = await client.readContract({
    address: info.feeVault, abi: feeVaultAbi, functionName: 'claimable',
    args: [tokenAddress, account], blockNumber: receipt.blockNumber,
  });
  if (paid <= 0n || remaining !== 0n) {
    throw new Error('Fee claim receipt payment or post-claim FeeVault balance did not reconcile. Keep the transaction hash for review.');
  }
  return { status: 'confirmed', hash, paid: paid.toString(), symbol: info.symbol, decimals: info.decimals };
}

export async function claimConcentratedPositionFees(poolAddress, tokenIdText, account) {
  assertAddress(poolAddress, 'ARL pool');
  assertAddress(account, 'Connected wallet');
  if (!isPositiveIntegerString(tokenIdText)) throw new Error('Enter the manager NFT token ID as a positive integer.');
  const tokenId = BigInt(tokenIdText);
  await assertLiveWallet(account);
  const client = getPublicClient();
  const blockNumber = await resolveAmmoraFinalizedHead([client], giwaSepoliaAutoRoute.finality);
  const manager = launch.concentratedPositionManager;
  const owner = await client.readContract({
    address: manager, abi: ammConcentratedPositionManagerV3Abi,
    functionName: 'ownerOf', args: [tokenId], blockNumber,
  });
  const position = await client.readContract({
    address: manager, abi: ammConcentratedPositionManagerV3Abi,
    functionName: 'getPosition', args: [tokenId], blockNumber,
  });
  if (position.pool.toLowerCase() !== poolAddress.toLowerCase()) throw new Error('The NFT position does not belong to the supplied ARL pool.');
  const sdk = poolClient(client, poolAddress);
  const poolState = await sdk.getPoolState();
  const [simulation, baseSymbol, baseDecimals, quoteSymbol, quoteDecimals] = await Promise.all([
    client.simulateContract({
      abi: ammConcentratedPositionManagerV3Abi,
      account,
      address: manager,
      functionName: 'claimPositionFees',
      args: [tokenId, owner],
    }),
    client.readContract({ address: poolState.baseToken, abi: erc20Abi, functionName: 'symbol', blockNumber }),
    client.readContract({ address: poolState.baseToken, abi: erc20Abi, functionName: 'decimals', blockNumber }),
    client.readContract({ address: poolState.quoteToken, abi: erc20Abi, functionName: 'symbol', blockNumber }),
    client.readContract({ address: poolState.quoteToken, abi: erc20Abi, functionName: 'decimals', blockNumber }),
  ]);
  const [claimableBase, claimableQuote] = simulation.result;
  if (claimableBase === 0n && claimableQuote === 0n) throw new Error('This position currently has no claimable fees.');
  const plan = await sdk.planClaimManagedConcentratedFees(tokenId, owner, account);
  await client.call({ account, to: plan.to, data: plan.data, blockNumber });
  await assertLiveWallet(account);
  const walletClient = createConnectedWalletClient(account);
  const hash = await walletClient.sendTransaction({
    account, to: plan.to, data: plan.data, chain: ammoraChain,
  });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') return { status: 'reverted', hash };
  const transfers = parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: receipt.logs, strict: false });
  const received = (token) => transfers
    .filter((log) => log.address.toLowerCase() === token.toLowerCase()
      && log.args.to?.toLowerCase() === owner.toLowerCase())
    .reduce((sum, log) => sum + log.args.value, 0n);
  const paidBase = received(poolState.baseToken);
  const paidQuote = received(poolState.quoteToken);
  if (paidBase === 0n && paidQuote === 0n) {
    throw new Error('The LP fee claim receipt contains no payment to the NFT owner. Keep the transaction hash for reconciliation.');
  }
  return {
    status: 'confirmed',
    hash,
    owner,
    baseSymbol,
    baseDecimals,
    quoteSymbol,
    quoteDecimals,
    baseAmount: paidBase.toString(),
    quoteAmount: paidQuote.toString(),
  };
}

export function formatCurveAmount(raw, decimals, maximumFractionDigits = 6) {
  const formatted = formatUnits(BigInt(raw), decimals);
  const [whole, fraction = ''] = formatted.split('.');
  const trimmed = fraction.slice(0, maximumFractionDigits).replace(/0+$/, '');
  return trimmed ? whole + '.' + trimmed : whole;
}
