import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Shell from './components/Shell.jsx';
import Dashboard from './pages/Dashboard.jsx';
import TokenStudio from './pages/TokenStudio.jsx';
import Launchpad from './pages/Launchpad.jsx';
import LaunchPreview from './pages/LaunchPreview.jsx';
import ConfigVault from './pages/ConfigVault.jsx';
import Activity from './pages/Activity.jsx';
import {
  CHAIN_ID,
  executeLaunch,
  explorerUrl,
  inspectLaunchConfig,
  prepareLaunchPreview,
  reconcileLaunchTransaction,
  simulateLaunchPreview,
  verifyDeployment,
} from './lib/ammora.js';
import { findLaunchableConfigId, forgetConfigId, readCachedConfigId, rememberConfigId } from './lib/configs.js';
import { buildMetadataUri } from './lib/metadata.js';
import { connectWallet, readWalletSnapshot, getInjectedProvider, switchToGiwaSepolia, disconnectWallet } from './lib/wallet.js';
import {
  createId,
  loadActivity,
  loadDrafts,
  ownerKey,
  persistActivity,
  persistDrafts,
  upsertDraft,
} from './lib/storage.js';

const MAX_STORED_ACTIVITIES = 200;
const TOAST_DURATION_MS = 6000;

const blankForm = {
  name: '',
  symbol: '',
  description: '',
  logoUrl: '',
  totalSupply: '',
  decimals: '6',
  metadataURI: '',
  configId: '',
};

export default function App() {
  const [page, setPage] = useState('dashboard');
  const [form, setForm] = useState(blankForm);
  const [drafts, setDrafts] = useState([]);
  const [activities, setActivities] = useState([]);
  const [dataOwner, setDataOwner] = useState(null);
  const [activeDraftId, setActiveDraftId] = useState(null);
  const [walletAddress, setWalletAddress] = useState(null);
  const [walletChainId, setWalletChainId] = useState(null);
  const [configReview, setConfigReview] = useState(null);
  const [deploymentStatus, setDeploymentStatus] = useState({ status: 'not_run' });
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [pendingLaunch, setPendingLaunch] = useState(null);
  const [deployResult, setDeployResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [studioError, setStudioError] = useState('');
  const [studioProgress, setStudioProgress] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [toast, setToast] = useState('');
  const [activityStorageWarning, setActivityStorageWarning] = useState(false);
  const toastTimer = useRef(null);

  // Drafts and the activity log belong to the connected wallet. Switching or disconnecting a wallet loads
  // that wallet's own data (or the guest bucket), so nobody sees another wallet's tokens or history.
  const owner = ownerKey(walletAddress);

  const notify = useCallback((message) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), TOAST_DURATION_MS);
  }, []);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  // Each page is a separate screen, so start at the top after navigating (matters on phones).
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [page]);

  useEffect(() => {
    setDrafts(loadDrafts(owner));
    setActivities(loadActivity(owner));
    setActiveDraftId(null);
    setDataOwner(owner);
  }, [owner]);

  // The Activity Log is this wallet's transaction journal. Only write it once the data in memory belongs to
  // the current owner, so one wallet's entries can never be saved under another wallet.
  useEffect(() => {
    if (dataOwner !== owner) return;
    setActivityStorageWarning(!persistActivity(activities.slice(0, MAX_STORED_ACTIVITIES), owner));
  }, [activities, dataOwner, owner]);

  useEffect(() => {
    let mounted = true;
    let provider = null;
    const invalidateWalletBoundReview = () => {
      setConfigReview(null);
      setPendingLaunch(null);
      setDeployResult(null);
      setPreviewError('');
      setStudioError('Your wallet account or network changed. Press the button again to prepare a new transaction.');
    };
    const onAccountsChanged = (accounts) => {
      setWalletAddress(Array.isArray(accounts) && accounts[0] ? accounts[0] : null);
      invalidateWalletBoundReview();
    };
    const onChainChanged = (chainHex) => {
      setWalletChainId(Number.parseInt(chainHex, 16));
      invalidateWalletBoundReview();
    };
    const onProviderDisconnect = () => {
      setWalletAddress(null);
      setWalletChainId(null);
      invalidateWalletBoundReview();
    };

    readWalletSnapshot().then((snapshot) => {
      if (!mounted) return;
      setWalletAddress(snapshot.address);
      setWalletChainId(snapshot.chainId);
      provider = getInjectedProvider();
      provider?.on?.('accountsChanged', onAccountsChanged);
      provider?.on?.('chainChanged', onChainChanged);
      provider?.on?.('disconnect', onProviderDisconnect);
    }).catch(() => undefined);

    return () => {
      mounted = false;
      provider?.removeListener?.('accountsChanged', onAccountsChanged);
      provider?.removeListener?.('chainChanged', onChainChanged);
      provider?.removeListener?.('disconnect', onProviderDisconnect);
    };
  }, [walletAddress]);

  const onConnect = async () => {
    try {
      const snapshot = await connectWallet();
      setWalletAddress(snapshot.address);
      setWalletChainId(snapshot.chainId);
      notify(snapshot.chainId === CHAIN_ID ? 'Wallet connected to GIWA Sepolia.' : 'Wallet connected. Switch to GIWA Sepolia to use launch tools.');
    } catch (error) {
      notify(error?.shortMessage || error?.message || 'Wallet connection failed.');
    }
  };

  const onDisconnect = async () => {
    try { await disconnectWallet(); } catch (error) { notify(error?.shortMessage || error?.message || 'Wallet disconnect failed.'); return; }
    setWalletAddress(null);
    setWalletChainId(null);
    setConfigReview(null);
    setPendingLaunch(null);
    setDeployResult(null);
    notify('Wallet disconnected from this app.');
  };

  const onSwitchNetwork = async () => {
    try {
      const snapshot = await switchToGiwaSepolia();
      setWalletAddress(snapshot.address);
      setWalletChainId(snapshot.chainId);
      notify(snapshot.chainId === CHAIN_ID ? 'GIWA Sepolia selected.' : 'Network switch was not confirmed.');
    } catch (error) {
      notify(error?.shortMessage || error?.message || 'Network switch failed.');
    }
  };

  const onVerifyDeployment = async () => {
    setVerificationBusy(true);
    setDeploymentStatus({ status: 'checking' });
    try {
      const result = await verifyDeployment();
      setDeploymentStatus(result);
      notify('Deployment runtime checks and Explorer source verification passed.');
    } catch (error) {
      const message = error?.shortMessage || error?.message || 'Deployment verification could not be completed.';
      setDeploymentStatus({ status: 'error', message });
      notify('Deployment verification is incomplete. Review the reported check.');
    } finally {
      setVerificationBusy(false);
    }
  };

  const onInvalidatePreview = useCallback(() => {
    setPendingLaunch(null);
    setDeployResult(null);
    setPreviewError('');
  }, []);

  // One button does everything: build the metadata link, find and inspect a launchable Config, prepare the
  // SDK transaction and open the review page. Nothing is sent to the wallet here.
  const onCreateToken = async () => {
    setBusy(true);
    setStudioError('');
    onInvalidatePreview();
    try {
      const metadataURI = buildMetadataUri({
        name: form.name, symbol: form.symbol, description: form.description, image: form.logoUrl,
      });

      let review = null;
      const cached = readCachedConfigId();
      if (cached) {
        setStudioProgress('Checking the token settings on-chain…');
        try {
          review = await inspectLaunchConfig(cached);
        } catch {
          forgetConfigId();
          review = null;
        }
      }
      if (!review) {
        setStudioProgress('Looking for a launchable Config…');
        const configId = await findLaunchableConfigId((checked) => {
          setStudioProgress('Looking for a launchable Config… (' + checked + ' checked)');
        });
        setStudioProgress('Checking the token settings on-chain…');
        review = await inspectLaunchConfig(configId);
      }
      rememberConfigId(review.configId);

      setConfigReview(review);
      setDeploymentStatus(review.deploymentVerification || { status: 'not_run' });
      const nextForm = {
        ...form,
        metadataURI,
        configId: review.configId,
        decimals: String(review.entry.config.tokenDecimals),
      };
      setForm(nextForm);
      setPendingLaunch(prepareLaunchPreview(nextForm, review));
      setDeployResult(null);
      setPreviewError('');
      setPage('preview');
    } catch (error) {
      setStudioError(error?.shortMessage || error?.message || 'Your token could not be prepared. Please try again.');
    } finally {
      setStudioProgress('');
      setBusy(false);
    }
  };

  const onSaveDraft = () => {
    const id = activeDraftId || createId();
    const next = upsertDraft(drafts, { ...form, id });
    if (!persistDrafts(next, owner)) {
      notify('Browser storage is unavailable or full. The draft was not saved.');
      return;
    }
    setDrafts(next);
    setActiveDraftId(id);
    notify('Draft saved for this wallet in this browser.');
  };

  const onNewDraft = () => {
    setForm(blankForm);
    setActiveDraftId(null);
    setConfigReview(null);
    onInvalidatePreview();
    setStudioError('');
    setPage('token');
  };

  const onEditDraft = (draft) => {
    setForm({
      ...blankForm,
      ...draft,
      decimals: String(draft.decimals ?? '6'),
      configId: String(draft.configId ?? ''),
    });
    setActiveDraftId(draft.id);
    setConfigReview(null);
    onInvalidatePreview();
    setStudioError('');
    setPage('token');
  };

  const onDeleteDraft = (id) => {
    const draft = drafts.find((item) => item.id === id);
    if (!window.confirm('Delete the draft ' + (draft?.name || 'Untitled token') + '?')) return;
    const next = drafts.filter((item) => item.id !== id);
    if (!persistDrafts(next, owner)) {
      notify('Browser storage is unavailable. The draft was not deleted.');
      return;
    }
    setDrafts(next);
    if (activeDraftId === id) setActiveDraftId(null);
    notify('Draft deleted.');
  };

  const onSimulate = async () => {
    setBusy(true);
    setPreviewError('');
    try {
      const provider = getInjectedProvider();
      if (!provider) throw new Error('The connected wallet provider is no longer available. Reconnect your wallet.');
      const [chainHex, accounts] = await Promise.all([
        provider.request({ method: 'eth_chainId' }),
        provider.request({ method: 'eth_accounts' }),
      ]);
      const liveChainId = Number.parseInt(chainHex, 16);
      if (liveChainId !== CHAIN_ID) throw new Error('The active wallet is no longer on GIWA Sepolia (' + CHAIN_ID + '). Switch networks and try again.');
      if (!Array.isArray(accounts) || !accounts.some((address) => address.toLowerCase() === walletAddress?.toLowerCase())) {
        throw new Error('The active wallet account changed. Reconnect and prepare a new transaction.');
      }
      const simulation = await simulateLaunchPreview(pendingLaunch, walletAddress);
      setPendingLaunch((current) => ({ ...current, simulation: simulation.status }));
      notify('The SDK-generated transaction passed simulation on the public RPC.');
    } catch (error) {
      setPendingLaunch((current) => current ? ({ ...current, simulation: 'failed' }) : current);
      setPreviewError(error?.shortMessage || error?.message || 'Simulation failed.');
    } finally {
      setBusy(false);
    }
  };

  const updateActivity = (hash, patch) => {
    setActivities((current) => current.map((item) => item.txHash === hash ? { ...item, ...patch } : item));
  };

  const onExecute = async () => {
    if (!pendingLaunch || !walletAddress) return;
    setBusy(true);
    setPreviewError('');
    setDeployResult(null);
    try {
      const result = await executeLaunch(pendingLaunch, walletAddress, (submission) => {
        const record = {
          id: submission.hash,
          txHash: submission.hash,
          configId: submission.configId,
          configHash: submission.configHash,
          factory: submission.factory,
          wallet: submission.wallet,
          chainId: submission.chainId,
          tokenName: submission.tokenName,
          tokenSymbol: submission.tokenSymbol,
          status: 'pending',
          createdAt: new Date().toISOString(),
        };
        setActivities((current) => [record, ...current.filter((item) => item.txHash !== submission.hash)]);
        notify('Transaction submitted. Waiting for canonical receipt…');
      }, getInjectedProvider());
      updateActivity(result.hash, {
        status: result.status,
        blockNumber: result.blockNumber,
        blockHash: result.blockHash,
        tokenAddress: result.tokenAddress,
        curveAddress: result.curveAddress,
        message: result.message,
        protocolVersion: result.protocolVersion,
      });
      setDeployResult(result);
      if (result.status === 'confirmed') {
        notify('Launch event reconciled. Token and curve addresses were read from the receipt.');
      } else if (result.status === 'failed') {
        notify('The transaction receipt reports a revert.');
      } else {
        notify('Transaction status requires receipt reconciliation. Do not resubmit.');
      }
    } catch (error) {
      setPreviewError(error?.shortMessage || error?.message || 'Launch execution failed before submission.');
    } finally {
      setBusy(false);
    }
  };

  const onRefreshActivity = async () => {
    const pending = activities.filter((item) => ['pending', 'confirmed_unreconciled'].includes(item.status));
    if (!pending.length) return;
    setBusy(true);
    try {
      const refreshed = await Promise.all(pending.map(async (item) => ({
        hash: item.txHash,
        result: await reconcileLaunchTransaction(item.txHash, item.configId, item.configHash),
      })));
      setActivities((current) => current.map((item) => {
        const match = refreshed.find((entry) => entry.hash === item.txHash);
        return match ? { ...item, ...match.result } : item;
      }));
      notify('Receipt reconciliation completed for ' + refreshed.length + ' transaction(s).');
    } catch (error) {
      notify(error?.shortMessage || error?.message || 'Receipt reconciliation could not be completed. The transaction was not marked failed.');
    } finally {
      setBusy(false);
    }
  };

  const onCopy = async (value) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      notify('Copied to clipboard.');
    } catch {
      notify('Clipboard access is unavailable in this browser.');
    }
  };

  // Notices are full sentences, so they use sentence case and end with a period.
  const walletNotice = useMemo(() => {
    if (!walletAddress) return 'Testnet only. Connect your wallet to create a token.';
    if (walletChainId !== CHAIN_ID) return 'The wallet is connected to chain ' + walletChainId + '. Switch to GIWA Sepolia (' + CHAIN_ID + ') before simulating or signing.';
    return 'Connected to GIWA Sepolia. Your drafts and activity are private to this wallet in this browser.';
  }, [walletAddress, walletChainId]);

  let content;
  switch (page) {
    case 'token':
      content = <TokenStudio
        form={form} setForm={setForm}
        walletAddress={walletAddress} onConnect={onConnect}
        onCreateToken={onCreateToken} onSaveDraft={onSaveDraft}
        busy={busy} progress={studioProgress} error={studioError}
      />;
      break;
    case 'liquidity':
      content = <Launchpad configReview={configReview} onNavigate={setPage} walletAddress={walletAddress} walletChainId={walletChainId} onConnect={onConnect} />;
      break;
    case 'preview':
      content = <LaunchPreview
        preview={pendingLaunch} walletAddress={walletAddress} walletChainId={walletChainId}
        onNavigate={setPage} onConnect={onConnect} onSimulate={onSimulate} onExecute={onExecute}
        busy={busy} error={previewError} result={deployResult}
      />;
      break;
    case 'vault':
      content = <ConfigVault drafts={drafts} onEdit={onEditDraft} onDelete={onDeleteDraft} onCreate={onNewDraft} />;
      break;
    case 'activity':
      content = <Activity items={activities} onRefresh={onRefreshActivity} busy={busy} onCopy={onCopy} explorerUrl={explorerUrl} />;
      break;
    default:
      content = <Dashboard
        walletAddress={walletAddress} walletChainId={walletChainId}
        activities={activities} onNavigate={setPage}
        deploymentStatus={deploymentStatus} onVerifyDeployment={onVerifyDeployment}
        verificationBusy={verificationBusy}
      />;
  }

  return (
    <>
      <Shell
        page={page} onNavigate={setPage} walletAddress={walletAddress} walletChainId={walletChainId}
        onConnect={onConnect} onDisconnect={onDisconnect} onSwitchNetwork={onSwitchNetwork}
        notice={activityStorageWarning ? walletNotice + ' Browser storage is unavailable; activity history may not persist on this device.' : walletNotice}
      >
        {content}
      </Shell>
      {toast && <div className="toast-message" role="status" aria-live="polite"><span />{toast}</div>}
    </>
  );
}
