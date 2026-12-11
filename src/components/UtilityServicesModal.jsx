import React, { useState } from 'react';
import { X, Zap, Tv, Smartphone, CheckCircle2, ShieldCheck, ArrowRight, History } from 'lucide-react';
import { useStore } from '../context/StoreContext';

const MOBILE_PLANS = [
  { amount: '299', label: '₹299 - 1.5GB/day (28 Days + Unlimited Calls)' },
  { amount: '719', label: '₹719 - 1.5GB/day (84 Days + Unlimited Calls)' },
  { amount: '199', label: '₹199 - 1GB/day (21 Days)' }
];

export default function UtilityServicesModal() {
  const {
    isUtilityModalOpen,
    setIsUtilityModalOpen,
    utilityType,
    utilityTransactions,
    submitUtilityTransaction
  } = useStore();

  const normalizeTab = (t) =>
    t === 'dth_mobile'
      ? 'mobile'
      : t === 'dth' || t === 'mobile' || t === 'electricity'
      ? t
      : 'electricity';

  const [tab, setTab] = useState(() => normalizeTab(utilityType));
  const [consumerNo, setConsumerNo] = useState('');
  const [biller, setBiller] = useState('TSSPDCL - Telangana Southern Power');
  const [elecAmount, setElecAmount] = useState('840');

  const [dthProvider, setDthProvider] = useState('Tata Play');
  const [dthSubscriberId, setDthSubscriberId] = useState('');
  const [dthAmount, setDthAmount] = useState('349');

  const [mobileNumber, setMobileNumber] = useState('');
  const [mobileOperator, setMobileOperator] = useState('Jio Prepaid');
  const [mobileAmount, setMobileAmount] = useState('299');

  const [isProcessing, setIsProcessing] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [formError, setFormError] = useState('');
  const [copiedTxn, setCopiedTxn] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  if (!isUtilityModalOpen) return null;

  const activeDetails = () => {
    if (tab === 'electricity') {
      return { provider: biller, accountNumber: consumerNo.trim(), amount: elecAmount };
    }
    if (tab === 'dth') {
      return { provider: dthProvider, accountNumber: dthSubscriberId.trim(), amount: dthAmount };
    }
    return { provider: mobileOperator, accountNumber: mobileNumber.trim(), amount: mobileAmount };
  };

  const handlePay = async (e) => {
    e.preventDefault();
    setFormError('');
    const details = activeDetails();

    if (!details.accountNumber) {
      setFormError('Please enter a valid consumer, subscriber, or mobile number.');
      return;
    }

    if (tab === 'mobile' && details.accountNumber.replace(/\D/g, '').length < 10) {
      setFormError('Please enter a valid 10-digit mobile number.');
      return;
    }

    setIsProcessing(true);
    const res = await submitUtilityTransaction({
      serviceType: tab,
      provider: details.provider,
      accountNumber: details.accountNumber,
      amount: Number(details.amount)
    });
    setIsProcessing(false);

    if (!res?.success) {
      setFormError(res?.error || 'Could not submit utility request.');
      return;
    }

    setReceipt(res.transaction);
  };

  const handleResetAndClose = () => {
    setReceipt(null);
    setFormError('');
    setIsProcessing(false);
    setIsUtilityModalOpen(false);
  };

  return (
    <div
      onClick={handleResetAndClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-ink/60 backdrop-blur-xs animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg bg-paper border border-hairline rounded-t-3xl sm:rounded-crate max-sm:border-b-0 p-5 sm:p-6 shadow-2xl space-y-4 sm:space-y-5 animate-scale-up max-sm:animate-slide-up max-h-[92vh] overflow-y-auto safe-area-bottom"
      >
        <div className="w-12 h-1 bg-ink/20 rounded-full mx-auto sm:hidden mb-1" />

        <div className="absolute top-4 right-4 flex items-center gap-1.5">
          {utilityTransactions.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className={`p-2 rounded-full border text-xs transition-colors ${
                showHistory ? 'bg-forest text-paper border-forest' : 'bg-cardcream text-ink-soft hover:text-ink border-hairline'
              }`}
              title="Recent Utility Receipts"
            >
              <History className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={handleResetAndClose}
            className="p-2 bg-cardcream text-ink-soft hover:text-ink rounded-full border border-hairline transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Title & Service Tabs */}
        <div className="space-y-3">
          <div className="flex items-center gap-2.5 pr-16">
            <div className="p-2.5 bg-saffron-base/20 text-ink rounded-xl border border-saffron-base/30">
              <Zap className="w-5 h-5 text-saffron-base" />
            </div>
            <div>
              <h2 className="font-serif font-bold text-xl text-ink">Bill Pay & Mobile Recharge</h2>
              <p className="text-xs text-ink-soft font-sans">
                0% convenience fee • Store-desk processing with reference receipt
              </p>
            </div>
          </div>

          {!showHistory && (
            <div className="grid grid-cols-3 gap-2 text-xs font-bold pt-1">
              <button
                type="button"
                onClick={() => {
                  setTab('electricity');
                  setReceipt(null);
                  setFormError('');
                }}
                className={`py-2 px-3 rounded-xl border flex items-center justify-center gap-1.5 transition-all ${
                  tab === 'electricity'
                    ? 'bg-forest text-paper border-forest shadow-xs'
                    : 'bg-cardcream text-ink-soft border-hairline'
                }`}
              >
                <Zap className="w-3.5 h-3.5" /> Electricity
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('dth');
                  setReceipt(null);
                  setFormError('');
                }}
                className={`py-2 px-3 rounded-xl border flex items-center justify-center gap-1.5 transition-all ${
                  tab === 'dth'
                    ? 'bg-forest text-paper border-forest shadow-xs'
                    : 'bg-cardcream text-ink-soft border-hairline'
                }`}
              >
                <Tv className="w-3.5 h-3.5" /> DTH Bill
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('mobile');
                  setReceipt(null);
                  setFormError('');
                }}
                className={`py-2 px-3 rounded-xl border flex items-center justify-center gap-1.5 transition-all ${
                  tab === 'mobile'
                    ? 'bg-forest text-paper border-forest shadow-xs'
                    : 'bg-cardcream text-ink-soft border-hairline'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" /> Mobile
              </button>
            </div>
          )}
        </div>

        {showHistory ? (
          <div className="space-y-2.5 max-h-80 overflow-y-auto">
            <h3 className="text-xs font-bold text-ink uppercase tracking-wider">Recent Utility Requests</h3>
            {utilityTransactions.map((txn) => (
              <div key={txn.id} className="p-3 bg-cardcream border border-hairline rounded-xl text-xs flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono font-bold text-forest">{txn.referenceId}</span>
                  <p className="font-semibold text-ink truncate">{txn.provider}</p>
                  <p className="text-[11px] text-ink-soft font-mono">Acc: {txn.accountNumber}</p>
                </div>
                <div className="text-right shrink-0">
                  <span className="font-mono font-bold text-sm text-ink block">₹{txn.amount}</span>
                  <span className="text-[10px] px-2 py-0.5 bg-forest/10 text-forest rounded-full font-bold">
                    {txn.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : receipt ? (
          <div className="p-7 text-center bg-forest/10 border border-forest/20 rounded-2xl space-y-3.5 animate-fade-in">
            <CheckCircle2 className="w-12 h-12 text-forest mx-auto" />
            <h3 className="font-serif font-bold text-lg text-forest">Request Recorded!</h3>
            <div className="p-3 bg-paper rounded-xl border border-hairline inline-flex items-center gap-2">
              <span className="text-xs text-ink-soft">Ref:</span>
              <span className="font-mono font-bold text-xs text-forest">{receipt.referenceId}</span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(receipt.referenceId);
                  setCopiedTxn(true);
                  setTimeout(() => setCopiedTxn(false), 2000);
                }}
                className="px-2 py-0.5 text-[10px] font-bold bg-cardcream hover:bg-forest/10 text-ink rounded border border-hairline transition-colors"
              >
                {copiedTxn ? 'Copied!' : 'Copy'}
              </button>
            </div>
            <p className="text-xs text-ink-soft">
              <strong className="text-ink">₹{receipt.amount}</strong> • {receipt.provider} ({receipt.accountNumber})
            </p>
            <p className="text-[11px] text-ink-soft">
              Pay at the Nissi Super Stores counter or via doorstep UPI on your next delivery.
            </p>
            <button
              onClick={handleResetAndClose}
              className="mt-2 px-5 py-2 bg-forest text-paper font-bold rounded-xl text-xs shadow-md hover:bg-forest-soft transition-all"
            >
              Done & Return to Store
            </button>
          </div>
        ) : (
          <form onSubmit={handlePay} className="space-y-4 text-xs">
            {formError && (
              <div className="p-2.5 bg-kumkum/10 border border-kumkum/30 text-kumkum rounded-xl font-semibold">
                {formError}
              </div>
            )}

            {tab === 'electricity' && (
              <div className="space-y-3">
                <div>
                  <label className="block font-semibold text-ink-soft mb-1">Select Electricity Board</label>
                  <select
                    value={biller}
                    onChange={(e) => setBiller(e.target.value)}
                    className="w-full p-2.5 bg-cardcream rounded-xl border border-hairline text-ink font-semibold focus:outline-none"
                  >
                    <option value="TSSPDCL - Telangana Southern Power">TSSPDCL - Telangana Southern Power</option>
                    <option value="TSNPDCL - Telangana Northern Power">TSNPDCL - Telangana Northern Power</option>
                    <option value="APCPDCL - Andhra Pradesh Central Power">APCPDCL - Andhra Pradesh Central Power</option>
                    <option value="APEPDCL - Andhra Pradesh Eastern Power">APEPDCL - Andhra Pradesh Eastern Power</option>
                    <option value="BESCOM - Bangalore Electricity Supply">BESCOM - Bangalore Electricity Supply</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-ink-soft mb-1">Unique Consumer Service Number (USC)</label>
                  <input
                    type="text"
                    required
                    value={consumerNo}
                    onChange={(e) => setConsumerNo(e.target.value)}
                    placeholder="e.g. 109823471"
                    className="w-full p-2.5 bg-cardcream rounded-xl border border-hairline text-ink font-mono font-bold focus:outline-none focus:border-forest"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-ink-soft mb-1">Bill Amount (₹)</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={elecAmount}
                    onChange={(e) => setElecAmount(e.target.value)}
                    className="w-full p-2.5 bg-cardcream rounded-xl border border-hairline text-forest font-mono font-bold text-base focus:outline-none focus:border-forest"
                  />
                </div>
              </div>
            )}

            {tab === 'dth' && (
              <div className="space-y-3">
                <div>
                  <label className="block font-semibold text-ink-soft mb-1">Select DTH Provider</label>
                  <select
                    value={dthProvider}
                    onChange={(e) => setDthProvider(e.target.value)}
                    className="w-full p-2.5 bg-cardcream rounded-xl border border-hairline text-ink font-semibold focus:outline-none"
                  >
                    <option value="Tata Play">Tata Play (formerly Tata Sky)</option>
                    <option value="Airtel Digital TV">Airtel Digital TV</option>
                    <option value="Sun Direct">Sun Direct DTH</option>
                    <option value="Dish TV">Dish TV India</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-ink-soft mb-1">Subscriber ID / Smartcard No.</label>
                  <input
                    type="text"
                    required
                    value={dthSubscriberId}
                    onChange={(e) => setDthSubscriberId(e.target.value)}
                    placeholder="e.g. 1029384756"
                    className="w-full p-2.5 bg-cardcream rounded-xl border border-hairline text-ink font-mono font-bold focus:outline-none focus:border-forest"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-ink-soft mb-1">Recharge Pack Amount (₹)</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={dthAmount}
                    onChange={(e) => setDthAmount(e.target.value)}
                    className="w-full p-2.5 bg-cardcream rounded-xl border border-hairline text-forest font-mono font-bold text-base focus:outline-none focus:border-forest"
                  />
                </div>
              </div>
            )}

            {tab === 'mobile' && (
              <div className="space-y-3">
                <div>
                  <label className="block font-semibold text-ink-soft mb-1">Operator</label>
                  <select
                    value={mobileOperator}
                    onChange={(e) => setMobileOperator(e.target.value)}
                    className="w-full p-2.5 bg-cardcream rounded-xl border border-hairline text-ink font-semibold focus:outline-none"
                  >
                    <option value="Jio Prepaid">Jio Prepaid</option>
                    <option value="Airtel Prepaid">Airtel Prepaid</option>
                    <option value="Vi (Vodafone Idea) Prepaid">Vi (Vodafone Idea) Prepaid</option>
                    <option value="BSNL Prepaid">BSNL Prepaid</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-ink-soft mb-1">Mobile Number</label>
                  <input
                    type="tel"
                    required
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="10-digit mobile number"
                    className="w-full p-2.5 bg-cardcream rounded-xl border border-hairline text-ink font-mono font-bold focus:outline-none focus:border-forest"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-ink-soft mb-1">Quick Plans</label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {MOBILE_PLANS.map((plan) => (
                      <button
                        key={plan.amount}
                        type="button"
                        onClick={() => setMobileAmount(plan.amount)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                          mobileAmount === plan.amount
                            ? 'bg-forest text-paper border-forest'
                            : 'bg-cardcream text-ink border-hairline hover:border-forest/40'
                        }`}
                      >
                        ₹{plan.amount}
                      </button>
                    ))}
                  </div>
                  <label className="block font-semibold text-ink-soft mb-1">Recharge Amount (₹)</label>
                  <input
                    type="number"
                    required
                    min="10"
                    value={mobileAmount}
                    onChange={(e) => setMobileAmount(e.target.value)}
                    placeholder="Enter plan amount"
                    className="w-full p-2.5 bg-cardcream rounded-xl border border-hairline text-forest font-mono font-bold text-base focus:outline-none focus:border-forest"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isProcessing}
              className="w-full py-3.5 bg-saffron-gradient text-ink font-bold rounded-xl text-sm shadow-md hover:brightness-105 transition-all flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-75"
            >
              {isProcessing ? (
                <>
                  <span className="w-4 h-4 border-2 border-ink border-t-transparent rounded-full animate-spin" />
                  <span>Recording Store-Desk Request...</span>
                </>
              ) : (
                <>
                  <span>Submit Bill / Recharge Request</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <p className="text-[10px] text-center text-ink-soft flex items-center justify-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-forest" />
              <span>Processed via Nissi Store Desk • 0% Convenience Fee</span>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
