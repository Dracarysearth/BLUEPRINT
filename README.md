# BLUEPRINT

**Design. Configure. Deploy.**

An independent, community-built launch workspace branded BLUEPRINT and built with the Ammora SDK for GIWA Sepolia (chain ID 91342). It is not an official Ammora product and is not a copy of GIWORA.

Source code: https://github.com/Dracarysearth/BLUEPRINT · Live site: https://blueprint-ammora.vercel.app

## Requirements

- Node.js 24
- npm
- A browser wallet: MetaMask, Rabby or another EIP-1193 injected wallet, or any wallet that supports WalletConnect (see [Wallet connection](#wallet-connection))

## Install and run

~~~bash
npm install
npm run dev
~~~

The local Vite server prints its URL (normally http://localhost:5173). The token metadata and logo upload endpoints (`api/`) are Vercel functions and are only available on a Vercel deployment or with `vercel dev`.

## Tests and production build

~~~bash
npm test
npm run build
npm run preview
~~~

`npm test` runs the Node test runner over `tests/`:

- `sdk-exports.test.js` and `sdk-imports.test.js` check that the SDK exports used by the application exist in the pinned SDK build. The second test reads the real `import` statements under `src/`, so it stays accurate as the code changes.
- `validation.test.js` covers metadata URI, token symbol, token ID and Config eligibility validation.
- `metadata.test.js` covers the generated metadata link, its length limit and the metadata endpoint.
- `upload.test.js` covers picture type detection by file signature and the upload rate limiter.
- `storage.test.js` covers the browser-local drafts and activity journal, including wallet separation and corrupt or unexpected stored data.
- `og-image.test.js` checks the generated share image and iOS icon (valid PNG, correct size, deterministic output).

`npm run build` first runs `scripts/generate-og-image.mjs`, which writes `public/og-image.png` (1200×630 share image used by `og:image` and `twitter:image`) and `public/apple-touch-icon.png` (iOS home-screen icon). The script uses only Node built-ins, the files are git-ignored, and a failure to generate them never fails the build. `npm run assets` regenerates them on their own.

GitHub Actions (`.github/workflows/build.yml`) runs `npm ci`, `npm test` and `npm run build` on every push to `main` and every pull request against `main`.

The tests cover pure logic only. Wallet connection, signing, picture upload to storage and on-chain transactions need a real wallet, storage and GIWA Sepolia test funds and are not covered by automated tests.

## Privacy and data handling

- **Per-wallet browser storage.** Drafts and the Activity Log are stored in this browser's local storage under the connected wallet's address. Another wallet, even in the same browser, sees only its own data. Before a wallet is connected a separate guest bucket is used. There is no account system or application database.
- **Your launches only.** The Launchpad lists only the tokens created by the connected wallet. Nothing is scanned until a wallet is connected, and switching or disconnecting the wallet clears the list.
- **On-chain data is public.** Anyone can read launches, Configs and curves directly from GIWA Sepolia or an Explorer, and the Launchpad can inspect any curve address a person pastes. The application only chooses not to list other people's launches.
- **Uploaded pictures are public.** A chosen logo is shrunk in the browser (at most 256 × 256 pixels, JPEG) and uploaded to a public Vercel Blob store so wallets and explorers can show it. Anyone with the address can view it, and the application has no way to delete it afterwards. Only JPEG, PNG and WebP files up to 256 KB are accepted, checked by file signature, at most 10 uploads per hour per visitor (best effort), and only from this site.
- **Token metadata is public.** The metadata link stored on-chain points to `api/metadata.js`, which builds the metadata document from the values inside the link (name, symbol, description and the logo address). Because the link is written to the blockchain, the name, symbol and logo are public. The endpoint stores nothing.
- **The remembered Config.** The last Config that passed inspection is remembered in this browser so the next launch is faster. It is public registry information, not personal data, and it is verified again before every launch.
- Private keys, seed phrases and wallet passwords are never requested or stored.

## Alignment with the official Ammora reference

The implementation was compared with the official `AmmoraLabs/ammora-examples` repository (`LAUNCHPAD.md`, `SDK-STATUS.md`, `src/quickstart/safe-swap.ts`, `src/launch/final-fill-and-graduate.ts`), which pins SDK 0.3.9 like this project.

What matches the reference:

- Explicit selection of the GIWA `auto-route` deployment, with runtime-pin and Explorer verification before wallet-facing steps; an Explorer failure is reported, never treated as success.
- Token creation with `buildCreateAmmoraV4Launch` (Creator = connected wallet, native creation value from the Config's `poolCreationFee`) and receipt reconciliation with `parseAmmoraV4LaunchCreatedReceipt`.
- Config listing with `getAmmoraV4NextConfigId` and `getAmmoraV4ConfigAtBlock`, as in the official `list-configs` example.
- Pre-graduation curve trades planned at the reviewed confirmed block (the official `planCurveAtBlock` approach): ordinary orders must be classified `full`, the final buy must be a `graduation-boundary` fill, and `swapExactInput` is encoded with the SDK's `ammoraLaunchPoolV4Abi` including the boundary flag.
- The final buy and migration are separate transactions; the unused input of a final buy is reported as unused input, not as a refund payment.
- Migration with `planMigrateAtBlock` and `parseAmmoraV4MigratedReceipt`.
- ARL pool swaps with `AmmoraSwapClient` created with the auto-route pool profiles and quoted at the confirmed finalized block, executed in direct-wallet mode with the reviewed 13-confirmation receipt wait.
- WETH wrapping through `deposit()` for only the needed amount (the official guide's wrap step).
- FeeVault and LP position fee claims with the own-beneficiary `claimFor` path and `planClaimManagedConcentratedFees`.

Where it differs, on purpose or by scope:

- Curve and final-fill orders use 1% slippage (the reference uses 1% for the final fill and a configurable 0.5% default elsewhere).
- The unused curve allowance after a final fill is not revoked automatically; the guide recommends revoking it to zero after reconciliation.
- Atomic Config + token + first buy, Compounding, token vesting and fee-split vaults are not implemented (see limitations).
- Wrapping and approvals are separate wallet prompts, and the final-fill/migration steps are separate user actions rather than a background migrator.

These comparisons were made by reading the reference source. The on-chain flows themselves still need to be exercised with a real wallet.

## Competition review: 60-second walkthrough

The homepage is designed to make the implementation scope and its verification boundaries inspectable without connecting a wallet.

1. Open **Dashboard** and run **Verify Deployment**. This is a read-only check against the selected SDK deployment; it does not request a wallet signature.
2. Review the pinned SDK version, GIWA Sepolia chain ID, auto-route V4 profile and the supported workflow steps.
3. Open **Token Studio**. Enter a token name and symbol and, optionally, choose a photo (it is shrunk and uploaded when chosen). The page does no other network work while it is open.
4. Press **Create My Token** (after connecting a wallet). The application builds the metadata link, finds a launchable Config in the V4 Registry (or reuses the remembered one), inspects it on-chain (V4 core, runtime bytecode and Explorer checks) and prepares the SDK-built transaction. This can take up to a minute on the public RPC, with a progress message.
5. **Transaction Review** summarises the token and tests the transaction on a public RPC automatically. Technical details (transaction payload and the full Config identity) are one click away.
6. Tick the confirmation and press **Confirm in Wallet**. The wallet prompt opens only after every listed requirement is met; the page lists what is still missing.
7. After submission, use **Activity** to reconcile the canonical receipt and LaunchCreated event. A submitted hash alone is not represented as a completed launch.

Use a dedicated test wallet on GIWA Sepolia and review the network, Config and transaction details yourself. The interface is not a substitute for independent economic review. Do not use mainnet funds or enter a seed phrase/private key into this application.

## Architecture at a glance

- `src/lib/ammora.js`: SDK deployment selection, rate-limit-aware public RPC client, confirmed-block reads, V4 Config checks, runtime/Explorer verification, calldata construction, simulation, wallet submission and receipt reconciliation for the token launch.
- `src/lib/launchpad.js`: Config Builder, launch discovery, curve inspection, ALC trading, final fill, migration, ARL swaps and fee claims.
- `src/lib/configs.js`: read-only scan of the V4 Config Registry used to find a launchable Config, plus the remembered Config.
- `src/lib/metadata.js` and `api/metadata.js`: the generated token metadata link and the Vercel function that serves it.
- `src/lib/image.js`, `src/lib/upload.js` and `api/upload-logo.js`: browser-side photo shrinking and upload, the pure upload checks, and the Vercel function that validates a picture and stores it in Vercel Blob. `api/package.json` holds the function's dependency (`@vercel/blob`); a `GET` on `/api/upload-logo` reports whether storage is configured.
- `src/lib/wallet.js`: injected EIP-1193 and WalletConnect connection, chain switching and account snapshot.
- `src/lib/validation.js`: pure validators (metadata URI, token symbol, token ID, Config eligibility) shared by the application and the tests.
- `src/lib/storage.js`: browser-local drafts and the transaction journal, separated per wallet. There is no application database or private-key custody.
- `src/lib/runtime-pins.giwa.json`: reviewed GIWA auto-route runtime hash manifest; it is checked against the SDK deployment profile before launch preparation.
- `src/pages/`: Dashboard, Token Studio, Launchpad (Curve Terminal, Config Policy and Config Builder views), Transaction Review, Draft Library and Activity Log.
- `src/components/ErrorBoundary.jsx`: shows a recovery screen instead of a blank page if a view fails to render.
- `src/polish.css`, `src/responsive-fixes.css`, `src/config-finder.css` and `src/studio-flow.css`: layout corrections, balanced columns, Token Studio styles and motion (disabled for reduced-motion users).
- `scripts/generate-og-image.mjs`: build-time generator for the share image and iOS icon.

## Wallet connection

- **Injected wallets** (browser extensions such as MetaMask or Rabby, and in-app wallet browsers) are used automatically when `window.ethereum` is present.
- **WalletConnect** (Reown) is used when no injected wallet exists, for example on iOS Safari and Android browsers. It requires a project ID from Reown Cloud configured as `VITE_WALLETCONNECT_PROJECT_ID`. Without it, those browsers cannot connect.
- The application requests only the `eth_sendTransaction` method from a WalletConnect session. It never requests blind-signing methods such as `eth_sign`.
- Every transaction is signed through the provider the user connected, whether injected or WalletConnect.
- Wallet account and chain changes are observed through EIP-1193 events. Disconnect clears the application session; revoke site permissions separately in your wallet.

## SDK-backed workflows in this release

The following workflows are implemented in the application and exposed through the Launchpad workspace. Availability is state- and network-dependent: a control being present does not make every Config, curve, pool or wallet eligible.

- **Config Builder:** Preview and create a new immutable V4 Config from an enabled, reviewed concentrated/WETH template. The SDK derives the curve, destination liquidity, migration reserves, vesting allocation and total supply, then the app verifies the creation receipt against Registry storage.
- **Config inspection and token launch:** Find an enabled Config in the registry, inspect it at a confirmed block, apply the supported GIWA V4 policy gates, prepare the SDK-built token and pre-graduation curve transaction, simulate it, and reconcile the LaunchCreated event with the reviewed Config identity.
- **Your launches and curve inspection:** Scan the most recent 100,000 blocks for LaunchCreated events created by the connected wallet, and inspect any curve's factory provenance, fee-policy binding, reserves, status and graduation progress at a confirmed block.
- **Pre-graduation ALC trading:** Request confirmed-block buy/sell quotes for Active curves. Ordinary orders must fill completely; execution plans the order at the reviewed confirmed block (the official `planCurveAtBlock` approach), derives the minimum output from the quote with 1% slippage, uses the chain clock for the deadline, requests only the required ERC-20 allowance, simulates the call (with retries for a lagging RPC node) and verifies the swap receipt.
- **WETH wrapping for buys:** Curve and pool buys are paid in WETH. If the wallet holds less WETH than the order needs, the missing amount is wrapped from ETH in a separate, disclosed wallet transaction, keeping a small ETH reserve for gas. Sells and quotes never wrap.
- **Graduation-boundary final fill:** Prepare a separate final-fill transaction only when the SDK classifies a buy as reaching the graduation boundary. The input is a maximum; the app parses consumed input, unused input and output, then checks the resulting curve status.
- **Concentrated migration:** Submit migration as a separate wallet transaction only after the curve reports ReadyToMigrate. The migration receipt event is checked against the curve's confirmed status and canonical pool.
- **Post-migration ARL swaps:** Quote and execute concentrated-pool swaps through `AmmoraSwapClient` (auto-route pool profiles, quote at the confirmed finalized block, direct-wallet execution) with 1% slippage. If that preparation step cannot run, for example because the wallet holds no WETH yet, the quote falls back to the SDK pool client's plan, which needs no balance. For buys, missing WETH is wrapped first.
- **Creator/Partner FeeVault claims:** Read claimable fees for a specified fee token and beneficiary, submit a wallet claim, and reconcile the received token transfers and remaining FeeVault balance.
- **ARL LP position fee claims:** Claim fees for a supplied concentrated-position manager NFT token ID and pool. The app checks NFT ownership and pool binding, simulates the claim and verifies token transfers to the NFT owner.

## Explicit limitations

- Config creation and token launch are separate operations. This release does not provide one atomic Config + token + first-buy transaction.
- The launch and Config Builder paths support concentrated migration mode only (`migrationMode: 0`). Compounding and unknown migration modes are rejected.
- Config Builder supports WETH-quoted concentrated templates only. It blocks affected Config #6, test-observation Config #10 and the known blocked Config hash.
- The token logo is the chosen photo, centred, cropped to a square and shrunk to at most 256 × 256 pixels (JPEG) before it is uploaded. It is a logo-sized copy, not the original photo. Uploaded pictures cannot be deleted by the application. Token Studio chooses the Config automatically and does not offer manual Config or metadata-link entry.
- ALC and ARL transactions use explicit direct-wallet execution. Aggregation-router and native-route execution are not implemented.
- Final fill and migration are separate, user-reviewed transactions; the app does not automate the full lifecycle or provide an automated migration-recovery workflow.
- LP position creation, adding/removing/rebalancing liquidity, vesting administration and AFS fee-split vault administration are not implemented. LP fee claims require the user to supply the position-manager NFT token ID and pool; automatic wallet NFT discovery is not included.
- The launch list scans only the most recent 100,000 blocks and only shows the connected wallet's own tokens. It is not a network-wide token directory or analytics index.
- The on-chain workflows have not been exercised end to end by automated tests. Verify each flow on GIWA Sepolia with a test wallet before relying on it.

Do not describe excluded capabilities as live. Use a dedicated GIWA Sepolia test wallet, review every Config and transaction, and verify the live deployment before the competition post.

## SDK and deployment

The project pins `@ammora-protocol/sdk@0.3.9` and uses React 19, Vite and viem. It explicitly selects `giwaSepoliaAutoRouteDeployment` and checks chain ID 91342 plus V4 launch protocol. It does not use the SDK implicit GIWA default.

RPC selection:
1. `VITE_AMMORA_RPC_URL`, if configured.
2. The RPC URL published by the selected SDK deployment.

Public RPC reads are serialized (600 ms apart by default) to reduce request-rate pressure, and a response that reports a rate limit is retried with backoff (1, 2, 4 and 8 seconds). Set `VITE_AMMORA_RPC_INTERVAL_MS` to an integer from 0 to 60000 to override the delay; the Vercel project sets it to 250 so that launch preparation is faster. Optional `.env.local` (see `.env.example`):

~~~bash
VITE_AMMORA_RPC_URL=
VITE_AMMORA_RPC_INTERVAL_MS=600
VITE_WALLETCONNECT_PROJECT_ID=
~~~

Do not commit `.env.local`. The application does not hardcode an RPC URL or Ammora protocol contract addresses: they come from the selected SDK deployment. The only fixed address is the canonical GIWA WETH token (`0x4200…000006`), which the supported-quote-asset check and the WETH wrapping step compare against.

## Deployment verification

The read-only verification, also required by Config inspection before a wallet-facing launch path, checks:

1. The selected RPC actually reports chain 91342.
2. The finalized block from the SDK auto-route profile.
3. The bundled reviewed GIWA auto-route runtime-pin manifest matches the SDK deployment's chain, slot and source commit, and contains pins for all SDK deployment contract addresses.
4. Runtime bytecode matches the reviewed hashes through `verifyAmmoraDeploymentRuntime`.
5. Explorer source verification for the factory, registry and the factory's immutable `tokenImplementation` and `curveImplementation` getter addresses through `checkContractVerification`.

Config inspection binds V4 core checks, runtime-bytecode checks and immutable Factory implementation-address reads to the same SDK 12-confirmation snapshot. Explorer source verification is an additional source/index status check on those addresses; it is not a block-pinned runtime-code check. A dashboard-only click is not required before launch review; Config inspection performs the checks again before preparing a wallet-facing call.

The bundled manifest is sourced from the official AmmoraLabs/ammora-examples repository at `src/quickstart/runtime-pins.giwa.json`. Runtime-pin matching and Explorer source verification are separate checks. If an RPC, Explorer or SDK verification endpoint is unavailable, the app reports an incomplete check; it does not silently treat a timeout as a successful verification.

## Implemented on-chain launch flow

1. Build the metadata link from the token name, symbol and logo.
2. Find a launchable Config (or reuse the remembered one) and read it with `getAmmoraV4ConfigAtBlock` at a confirmed SDK snapshot.
3. Verify the V4 Config Registry, Launch Factory, Graduation Adapter and Fee Policy through `verifyAmmoraV4CoreAtBlock`.
4. Reject affected Config #6 and the affected Config hash; require the selected Config to be enabled and explicitly support only `migrationMode: 0` (concentrated). Compounding and unknown modes are refused.
5. Apply the documented GIWA graduation-readiness gates: quote asset must be the supported WETH path, `migrationBaseThreshold` must equal zero, and `migrationQuoteThreshold` and Config `totalSupply` must be positive. Other quote assets are refused until this app implements the required token-policy/admission checks.
6. Build launch calldata with `buildCreateAmmoraV4Launch`.
7. Simulate the generated call with viem at the inspected block. This runs automatically when Transaction Review opens with a connected wallet on GIWA Sepolia.
8. Require one explicit in-app confirmation. The page states that the application does not certify the Config's economics, which remain the person's responsibility to review.
9. Re-check the live EIP-1193 chain ID and active account immediately before opening the wallet signature prompt. Any wallet, network or payload change resets the confirmation.
10. Wait for a receipt and parse LaunchCreated with `parseAmmoraV4LaunchCreatedReceipt`. Reconcile emitted Config ID/hash before showing the deployed token and curve addresses.

Private keys are never requested or stored.

## Current boundaries

- **Config inspection and token + pre-graduation curve creation use the documented SDK flow.** Config Builder is a separate on-chain Config transaction; wallet signing is performed by the connected wallet provider.
- Transaction Review offers the full SDK Config, curve segments and key recipient identities under Technical details. The launch path blocks unsupported quote assets, non-zero `migrationBaseThreshold`, non-positive quote threshold/total supply, affected or disabled Configs, and non-concentrated migration modes.
- The Config chosen automatically is the newest one that passes the launch gates; it is not a recommendation. Its sale-plus-graduation budget, fee recipients, LP allocation, permanent locks and vesting are the person's to review. This is not an automated economic-readiness proof.
- **Config #6 is blocked** for new launches even when enabled. An enabled Config is not automatically economically safe.
- The Config Policy view (Launchpad → Config Policy) shows Config data returned by the SDK. It does not fabricate balances, reserves, LP positions, quotes or estimated amounts; live pool operations are handled separately in the Curve Terminal after a curve is migrated.
- The Draft Library stores drafts for the connected wallet in this browser only; it does not create on-chain Configs.
- Activity records this wallet's launch submissions made in this browser, not complete wallet history or a network-wide index. It is stored in local storage (up to the 200 most recent entries).
- Launchpad actions are separate wallet transactions and depend on the selected curve/pool state, supported Config policy, account permissions, balances and successful network receipts. The interface does not guarantee that an arbitrary curve can be traded or migrated.

## Vercel

Production: https://blueprint-ammora.vercel.app

The dashboard links to the official Ammora launchpad guide and public SDK example repository for reviewers. This repository is an independent community build and does not claim official Ammora endorsement or distribute competition SBTs.

The GitHub repository is linked to Vercel. Merges to `main` create production deployments and pull requests create preview deployments. Framework: Vite; build command: `npm run build`; output directory: `dist`; Node.js: 24.x. The `api/` folder is deployed as Vercel functions and installs its own dependencies from `api/package.json`. Logo uploads need a public Vercel Blob store connected to the project, which provides the `BLOB_READ_WRITE_TOKEN` environment variable; without it, picture upload reports that it is unavailable and tokens can still be created without a logo. Configure `VITE_AMMORA_RPC_URL` only when an approved RPC override is needed, and `VITE_WALLETCONNECT_PROJECT_ID` to enable mobile wallets. Redeploy after changing environment variables.

## Official references

- https://docs.ammora.org/llms.txt
- https://docs.ammora.org/guides/sdk-quickstart
- https://docs.ammora.org/guides/launchpad
- https://docs.ammora.org/guides/sdk-status
- https://docs.ammora.org/examples
- https://github.com/AmmoraLabs/ammora-examples
- https://github.com/slippage7/giwora

## License

Released under the [MIT License](LICENSE).

`src/lib/runtime-pins.giwa.json` is taken from `AmmoraLabs/ammora-examples`, which is also MIT licensed (Copyright (c) 2026 Ammora Labs). Its copyright and permission notice apply to that file.
