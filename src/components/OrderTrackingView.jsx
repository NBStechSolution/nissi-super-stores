import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  MapPin,
  ShieldCheck,
  Zap,
  Play,
  Printer,
  XCircle,
  RotateCcw,
  CreditCard,
  CheckCircle2,
  QrCode,
  X,
  MessageSquare,
  RefreshCw,
  Phone,
  Clock,
  Truck,
  Smartphone
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import EmergencySlaBadge from './EmergencySlaBadge';
import { computeGstBreakdown } from '../utils/storeHelpers';

const TIMELINE_STEPS = [
  { id: 'Placed', label: 'Order Placed', icon: '📝' },
  { id: 'Confirmed', label: 'Confirmed', icon: '✅' },
  { id: 'Preparing', label: 'Preparing', icon: '🧺' },
  { id: 'Packed', label: 'Packed', icon: '📦' },
  { id: 'Out for Delivery', label: 'Out for Delivery', icon: '🛵' },
  { id: 'Delivered', label: 'Delivered', icon: '🏠' }
];

export default function OrderTrackingView() {
  const {
    activeOrder,
    updateOrderStatus,
    cancelOrder,
    reorderOrder,
    orders,
    products,
    setActiveOrderId,
    setActiveView,
    refreshCustomerOrders,
    fetchOrderEvents,
    isAdminOrStaff,
    isManagementUser,
    PAYMENT_CONFIG
  } = useStore();
  const [isPrintOpen, setIsPrintOpen] = useState(false);
  const [isPayQrOpen, setIsPayQrOpen] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [qrMode, setQrMode] = useState('dynamic'); // 'dynamic' | 'merchant'
  const [isRefreshingOrders, setIsRefreshingOrders] = useState(false);
  const [actionMessage, setActionMessage] = useState('');
  const [orderEvents, setOrderEvents] = useState([]);

  const activeOrderIdKey = activeOrder?.id || '';
  const activeOrderStatusKey = activeOrder?.status || '';

  useEffect(() => {
    if (!activeOrderIdKey || !fetchOrderEvents) {
      return undefined;
    }
    let mounted = true;
    fetchOrderEvents(activeOrderIdKey).then((events) => {
      if (mounted && Array.isArray(events)) {
        setOrderEvents(events);
      }
    });
    return () => {
      mounted = false;
    };
  }, [activeOrderIdKey, activeOrderStatusKey, fetchOrderEvents]);

  const currentStatus = activeOrder ? activeOrder.status : 'Placed';
  const isCancelled = currentStatus === 'Cancelled';

  const activeStepIndex = isCancelled
    ? -1
    : TIMELINE_STEPS.findIndex((s) => s.id === currentStatus);

  const calculateProgressPercent = () => {
    if (isCancelled) return 0;
    if (activeStepIndex === -1) return 0;
    return (activeStepIndex / (TIMELINE_STEPS.length - 1)) * 100;
  };

  const handleNextStep = async () => {
    const nextStatus = isCancelled
      ? 'Placed'
      : TIMELINE_STEPS[(activeStepIndex + 1) % TIMELINE_STEPS.length].id;
    const res = await updateOrderStatus(activeOrder.id, nextStatus);
    if (res && res.ok === false && res.error) {
      setActionMessage(res.error);
      setTimeout(() => setActionMessage(''), 4000);
    }
  };

  // Only allow cancellation during initial prep stages (Placed, Confirmed, Preparing)
  const canCancelOrder = !isCancelled && activeStepIndex >= 0 && activeStepIndex <= 2;

  const handleCancelOrder = async () => {
    if (!canCancelOrder) return;
    const res = await cancelOrder(activeOrder.id);
    if (!res?.success && res?.message) {
      setActionMessage(res.message);
      setTimeout(() => setActionMessage(''), 4000);
    }
  };

  const handleReorderItems = () => {
    const res = reorderOrder(activeOrder);
    if (res?.storeClosed) {
      setActionMessage('Store is currently closed for orders.');
      setTimeout(() => setActionMessage(''), 4000);
    } else if (res?.skippedItems?.length > 0) {
      setActionMessage(`Added ${res.addedCount} item(s). Unavailable/out of stock: ${res.skippedItems.join(', ')}`);
      setTimeout(() => setActionMessage(''), 5000);
    }
  };

  const handleRefreshOrders = async () => {
    if (!refreshCustomerOrders || isRefreshingOrders) return;
    setIsRefreshingOrders(true);
    try {
      await refreshCustomerOrders();
      setActionMessage('Order tracking status synced.');
      setTimeout(() => setActionMessage(''), 2500);
    } finally {
      setIsRefreshingOrders(false);
    }
  };

  const resolveItemName = (item) => {
    if (item.name) return item.name;
    const found = products.find((p) => p.id === (item.productId || item.id));
    return found?.name || item.unit || 'Kirana Item';
  };

  if (!activeOrder) {
    return (
      <div className="max-w-md mx-auto my-12 p-8 bg-cardcream border border-hairline rounded-crate text-center space-y-4 shadow-xs">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-forest/10 flex items-center justify-center text-3xl">
          📦
        </div>
        <h2 className="font-serif font-bold text-xl text-ink">No Orders Yet</h2>
        <p className="text-xs text-ink-soft leading-relaxed">
          You don&apos;t have any active kirana orders right now. Explore our store catalogue to order daily fresh items.
        </p>
        <div className="flex items-center justify-center gap-2">
          <button
            onClick={() => setActiveView('home')}
            className="px-5 py-2.5 bg-forest text-paper font-bold text-xs rounded-xl shadow-xs hover:bg-forest-soft transition-all cursor-pointer"
          >
            Browse Catalogue
          </button>
          <button
            onClick={handleRefreshOrders}
            disabled={isRefreshingOrders}
            className="px-4 py-2.5 bg-paper border border-hairline text-ink font-bold text-xs rounded-xl shadow-xs hover:border-forest transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingOrders ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto py-6 px-4 space-y-6">

      {/* Header & Order Selector Rail */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-cardcream p-5 rounded-crate border border-hairline shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-serif font-bold text-2xl text-ink">Order #{activeOrder.id}</h1>
            {activeOrder.isEmergency && (
              <span className="px-2.5 py-0.5 bg-kumkum text-paper rounded-full text-xs font-bold animate-pulse flex items-center gap-1">
                <Zap className="w-3 h-3 fill-paper" /> 15-Min Emergency
              </span>
            )}
            <EmergencySlaBadge
              isEmergency={activeOrder.isEmergency}
              status={activeOrder.status}
              createdAt={activeOrder.createdAt}
            />
          </div>
          <p className="text-xs text-ink-soft font-sans mt-0.5">
            Placed on {activeOrder.placedAt} • Delivery Slot: <span className="font-semibold text-forest">{activeOrder.deliveryWindow}</span>
          </p>
        </div>

        {/* Switch Order Dropdown & Reorder button */}
        <div className="flex items-center gap-2 flex-wrap">
          <label className="text-xs text-ink-soft font-medium">Switch Order:</label>
          <select
            value={activeOrder.id}
            onChange={(e) => setActiveOrderId(e.target.value)}
            className="px-3 py-1.5 bg-paper rounded-xl border border-hairline text-xs font-semibold text-ink focus:outline-none max-w-xs truncate"
          >
            {orders.map((ord) => (
              <option key={ord.id} value={ord.id}>
                #{ord.id} • {ord.status} • ₹{ord.totalAmount}
              </option>
            ))}
          </select>

          <button
            onClick={handleRefreshOrders}
            disabled={isRefreshingOrders}
            className="px-3 py-1.5 bg-paper hover:border-forest text-ink rounded-xl text-xs font-bold border border-hairline transition-colors flex items-center gap-1.5 cursor-pointer"
            title="Check latest live status from store"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingOrders ? 'animate-spin text-forest' : ''}`} />
            <span>{isRefreshingOrders ? 'Refreshing...' : 'Refresh Status'}</span>
          </button>

          <button
            onClick={handleReorderItems}
            className="px-3 py-1.5 bg-forest text-paper hover:bg-forest-soft rounded-xl text-xs font-bold shadow-xs transition-colors flex items-center gap-1.5"
            title="Add all items from this order back to basket"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Re-order</span>
          </button>

          <a
            href={`https://wa.me/${(PAYMENT_CONFIG?.supportPhone || '919989069151').replace(/\D/g, '')}?text=${encodeURIComponent(`Hi Nissi Super Stores! I am tracking my order #${activeOrder.id} for ${activeOrder.customerName || 'Customer'}.`)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 bg-forest/10 hover:bg-forest/20 text-forest font-bold rounded-xl text-xs border border-forest/30 transition-colors flex items-center gap-1.5"
            title="Chat with Nissi Super Stores Support on WhatsApp"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>WhatsApp Support</span>
          </a>
        </div>
      </div>

      {/* Action Feedback Banner */}
      {actionMessage && (
        <div className="p-3 bg-saffron-base/20 border border-saffron-base/40 rounded-xl text-xs font-semibold text-ink">
          {actionMessage}
        </div>
      )}

      {/* Interactive Timeline Step Simulator Control Bar (Management / Staff Only) or Clean Customer Status Bar */}
      {isAdminOrStaff ? (
        <div className="bg-forest/10 border border-forest/20 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-bold text-forest">Order Status Controls:</span>
            <span className="px-2.5 py-1 bg-paper text-ink rounded-lg font-mono font-semibold border border-hairline">
              Current: {currentStatus}
            </span>
            <span className="text-[11px] text-ink-soft hidden md:inline">
              • Expected: {activeOrder.isEmergency ? '15 mins from dispatch' : activeOrder.deliveryWindow}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleNextStep}
              className="px-3.5 py-1.5 bg-forest hover:bg-forest-soft text-paper rounded-xl font-bold transition-all flex items-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-paper" />
              <span>Advance Status</span>
            </button>
            {!isCancelled && (
              <button
                onClick={handleCancelOrder}
                disabled={!canCancelOrder}
                title={
                  canCancelOrder
                    ? 'Cancel order before packing starts'
                    : 'Cannot cancel once order is packed or out for delivery'
                }
                className={`px-3.5 py-1.5 rounded-xl font-semibold border transition-all flex items-center gap-1 ${
                  canCancelOrder
                    ? 'bg-kumkum/10 hover:bg-kumkum/20 text-kumkum border-kumkum/30 cursor-pointer active:scale-95'
                    : 'bg-paper text-ink-soft/40 border-hairline cursor-not-allowed opacity-60'
                }`}
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>{canCancelOrder ? 'Cancel Order' : 'Cannot Cancel (Packed)'}</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-cardcream/80 border border-hairline p-3.5 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-bold text-forest">Order Status:</span>
            <span className="px-2.5 py-1 bg-paper text-ink font-bold rounded-lg border border-hairline">
              {currentStatus}
            </span>
            <span className="text-[11px] text-ink-soft">
              • Estimated Delivery: {activeOrder.isEmergency ? 'Within 15 Mins' : activeOrder.deliveryWindow}
            </span>
          </div>
          {!isCancelled && canCancelOrder && (
            <button
              onClick={handleCancelOrder}
              className="px-3 py-1.5 rounded-xl font-semibold border border-kumkum/30 bg-kumkum/10 hover:bg-kumkum/20 text-kumkum transition-all flex items-center gap-1 cursor-pointer"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Cancel Order</span>
            </button>
          )}
        </div>
      )}

      {/* Main Horizontal Timeline Card */}
      <div className="bg-cardcream border border-hairline rounded-2xl sm:rounded-crate p-4 sm:p-8 shadow-md space-y-6 sm:space-y-8">

        {!isCancelled ? (
          <div className="relative pt-2 sm:pt-4 pb-2">
            <div className="absolute top-6 sm:top-8 left-4 right-4 sm:left-6 sm:right-6 h-1 sm:h-1.5 bg-hairline/70 rounded-full" />

            <motion.div
              className="absolute top-6 sm:top-8 left-4 sm:left-6 h-1 sm:h-1.5 bg-forest rounded-full"
              initial={{ width: '0%' }}
              animate={{ width: `${calculateProgressPercent()}%` }}
              transition={{ duration: 0.8, ease: 'easeInOut' }}
            />

            <div className="relative z-10 flex items-center justify-between">
              {TIMELINE_STEPS.map((step, index) => {
                const isCompleted = index <= activeStepIndex;
                const isCurrent = index === activeStepIndex;

                return (
                  <div key={step.id} className="flex flex-col items-center text-center max-w-[68px] sm:max-w-[80px]">
                    <motion.div
                      animate={{
                        scale: isCurrent ? 1.15 : 1,
                        boxShadow: isCurrent ? '0 0 14px rgba(18, 48, 39, 0.35)' : 'none'
                      }}
                      className={`w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-xs sm:text-base border-2 transition-all shrink-0 ${
                        isCompleted
                          ? 'bg-forest text-paper border-forest'
                          : 'bg-paper text-ink-soft/40 border-hairline'
                      }`}
                    >
                      {isCompleted ? step.icon : index + 1}
                    </motion.div>
                    <span
                      className={`text-[10px] sm:text-[11px] font-semibold mt-1.5 sm:mt-2.5 leading-tight ${
                        isCurrent
                          ? 'text-forest font-bold'
                          : isCompleted
                          ? 'text-ink'
                          : 'text-ink-soft/40'
                      }`}
                    >
                      {step.label}
                    </span>
                    <span className="hidden xs:inline text-[9px] sm:text-[10px] text-ink-soft/60 font-mono mt-0.5">
                      {step.id === 'Placed'
                        ? activeOrder.placedAt || 'Done'
                        : step.id === 'Delivered' && activeOrder.deliveredAt
                        ? activeOrder.deliveredAt
                        : isCurrent
                        ? 'Current'
                        : isCompleted
                        ? 'Done'
                        : 'Pending'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="p-6 bg-kumkum/10 border border-kumkum/30 rounded-2xl text-center space-y-3">
            <div className="w-12 h-12 bg-kumkum text-paper rounded-full flex items-center justify-center mx-auto text-xl font-bold">
              ✕
            </div>
            <h3 className="font-serif font-bold text-lg text-kumkum">
              {activeOrder.paymentStatus === 'Paid'
                ? 'Order Cancelled & Refund Initiated'
                : 'Order Cancelled'}
            </h3>
            <p className="text-xs text-ink-soft max-w-md mx-auto">
              {activeOrder.paymentStatus === 'Paid'
                ? 'This order was cancelled. Any collected amount will be refunded by Nissi Super Stores support.'
                : 'This order was cancelled before packing/dispatch. No doorstep payment was collected.'}
            </p>
            {isManagementUser && (
              <button
                onClick={async () => {
                  const res = await updateOrderStatus(activeOrder.id, 'Placed');
                  if (res && res.ok === false && res.error) {
                    setActionMessage(res.error);
                    setTimeout(() => setActionMessage(''), 4000);
                  }
                }}
                className="px-4 py-2 bg-kumkum text-paper rounded-xl text-xs font-bold hover:bg-kumkum/90 cursor-pointer"
              >
                Restore Order Status (Admin)
              </button>
            )}
          </div>
        )}

        {/* Active Order Details Card */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-hairline">

          {/* Delivery & Address Info */}
          <div className="space-y-3 text-xs">
            <h3 className="font-serif font-semibold text-sm text-ink flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-forest" />
              <span>Delivery Details</span>
            </h3>
            <div className="p-3.5 bg-paper rounded-xl border border-hairline space-y-1.5">
              <p className="font-bold text-ink">{activeOrder.customerName || 'Customer'}</p>
              <p className="text-ink-soft">{activeOrder.address || ''}</p>
              <p className="text-ink-soft/70 font-mono">{activeOrder.phone || ''}</p>
            </div>

            {activeOrder.assignedRider && (
              <div className="p-3 bg-forest/5 rounded-xl border border-forest/20 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold text-forest uppercase tracking-wider flex items-center gap-1">
                    <Truck className="w-3 h-3" /> Assigned Delivery Partner
                  </span>
                  <p className="font-semibold text-ink truncate mt-0.5">{activeOrder.assignedRider}</p>
                </div>
                {(() => {
                  const phoneMatch = String(activeOrder.assignedRider).match(/(\+?\d[\d\s-]{8,14}\d)/);
                  const cleanDigits = phoneMatch ? phoneMatch[1].replace(/[^\d+]/g, '') : '';
                  return cleanDigits ? (
                    <a
                      href={`tel:${cleanDigits}`}
                      className="px-2.5 py-1.5 bg-forest text-paper rounded-lg text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                    >
                      <Phone className="w-3 h-3" /> Call Rider
                    </a>
                  ) : null;
                })()}
              </div>
            )}

            {orderEvents.length > 0 && (
              <div className="p-3 bg-paper rounded-xl border border-hairline space-y-1.5">
                <span className="text-[10px] font-bold text-ink-soft uppercase tracking-wider flex items-center gap-1">
                  <Clock className="w-3 h-3 text-forest" /> Live Status Log
                </span>
                <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                  {orderEvents.map((ev) => (
                    <div key={ev.id} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-ink truncate">{ev.note}</span>
                      <span className="text-[10px] text-ink-soft font-mono shrink-0">
                        {ev.createdAt
                          ? new Date(ev.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                          : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Order Items Summary */}
          <div className="space-y-3 text-xs">
            <h3 className="font-serif font-semibold text-sm text-ink flex items-center justify-between">
              <span>Items in this Order ({(activeOrder.items || []).length})</span>
              <span className="font-mono font-bold text-forest">₹{activeOrder.totalAmount}</span>
            </h3>
            <div className="p-3.5 bg-paper rounded-xl border border-hairline space-y-2">
              {(activeOrder.items || []).map((item, idx) => (
                <div key={item.cartItemId || item.id || idx} className="flex justify-between items-center text-ink-soft text-xs">
                  <span className="flex items-center gap-1.5 flex-wrap">
                    <span>{item.quantity}x {resolveItemName(item)}</span>
                    {item.unit && (
                      <span className="px-1.5 py-0.2 rounded bg-cardcream text-ink text-[10px] font-semibold border border-hairline">
                        {item.unit}
                      </span>
                    )}
                  </span>
                  <span className="font-mono font-semibold text-ink">₹{item.price * item.quantity}</span>
                </div>
              ))}
              {activeOrder.discountAmount > 0 && (
                <div className="flex justify-between items-center text-forest font-semibold">
                  <span>Coupon Discount ({activeOrder.appliedCoupon})</span>
                  <span>-₹{activeOrder.discountAmount}</span>
                </div>
              )}
              <div className="pt-2 border-t border-hairline/50 flex justify-between font-bold text-forest">
                <span>Delivery Charge</span>
                <span>{activeOrder.deliveryFee && activeOrder.deliveryFee > 0 ? `+₹${activeOrder.deliveryFee}` : '₹0 (FREE)'}</span>
              </div>
              {Number(activeOrder.emergencyFee || 0) > 0 && (
                <div className="flex justify-between font-bold text-kumkum">
                  <span>15-Min Emergency Charge</span>
                  <span>+₹{activeOrder.emergencyFee}</span>
                </div>
              )}
            </div>
          </div>

        </div>

      </div>

      {/* Order Payment Status Card */}
      <div className="p-5 bg-cardcream border border-hairline rounded-crate shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-hairline pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-forest/10 text-forest rounded-xl shrink-0">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-serif font-bold text-sm text-ink">Payment Information</h3>
                {activeOrder.paymentStatus === 'Paid' ? (
                  <span className="px-2.5 py-0.5 bg-forest text-paper text-[10px] font-bold rounded-full flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-saffron-highlight" /> Paid at Doorstep
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 bg-forest/10 text-forest text-[10px] font-bold rounded-full border border-forest/20">
                    Pay on Delivery
                  </span>
                )}
              </div>
              <p className="text-xs text-ink-soft mt-0.5">
                Mode: <strong className="text-ink">{activeOrder.paymentMethod || 'Doorstep UPI'}</strong> • Total: <strong className="text-forest font-mono">₹{activeOrder.totalAmount}</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setIsPayQrOpen(true)}
              className="px-3 py-1.5 bg-paper hover:bg-cardcream text-forest font-bold text-xs rounded-xl border border-forest/30 flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>{activeOrder.paymentStatus === 'Paid' ? 'View Payment Receipt' : 'Preview Store QR'}</span>
            </button>
          </div>
        </div>

        {/* Payment Sub-details / Guidance */}
        {activeOrder.paymentStatus !== 'Paid' ? (
          <div className="p-3 bg-forest/5 border border-forest/20 rounded-xl text-xs space-y-1">
            <p className="font-bold text-forest flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5" />
              <span>Doorstep Payment Collection (₹{activeOrder.totalAmount})</span>
            </p>
            <p className="text-[11px] text-ink-soft leading-relaxed">
              No advance payment needed. Please keep your UPI app (PhonePe, Google Pay, Paytm, BHIM) or cash ready. Your delivery partner will present the official store scanner on their phone upon arrival at your doorstep.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-2.5 bg-paper rounded-xl border border-hairline">
              <span className="text-[10px] text-ink-soft block font-medium">PAYMENT STATUS</span>
              <span className="font-bold text-forest text-xs flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3 text-forest" /> Paid & Verified
              </span>
            </div>

            <div className="p-2.5 bg-paper rounded-xl border border-hairline">
              <span className="text-[10px] text-ink-soft block font-medium">TRANSACTION REF / UTR</span>
              <span className="font-mono font-bold text-ink text-xs">
                {activeOrder.utr || 'COLLECTED-AT-DOORSTEP'}
              </span>
            </div>

            <div className="p-2.5 bg-paper rounded-xl border border-hairline">
              <span className="text-[10px] text-ink-soft block font-medium">BENEFICIARY UPI ID</span>
              <span className="font-mono font-bold text-forest text-xs">
                {activeOrder.upiId || PAYMENT_CONFIG?.upiId || 'abicharan07@axl'}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Delivery Handover Status Banner (No OTP) */}
      {!isCancelled && (
        <div className="p-4 sm:p-5 bg-cardcream border border-hairline rounded-crate flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-forest/10 text-forest rounded-xl shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-serif font-bold text-sm text-ink">Doorstep Handover Status</h3>
                {currentStatus === 'Delivered' ? (
                  <span className="px-2.5 py-0.5 bg-forest/15 text-forest text-[11px] font-bold rounded-full">
                    ✓ Handover Completed
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 bg-forest/10 text-forest text-[11px] font-bold rounded-full">
                    Direct Handover (No PIN Required)
                  </span>
                )}
              </div>
              <p className="text-xs text-ink-soft mt-0.5">
                {currentStatus === 'Delivered'
                  ? 'Your groceries have been safely delivered to your doorstep.'
                  : 'Rider will deliver directly to your address. Instant, frictionless delivery.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
            <button
              onClick={() => setIsPrintOpen(true)}
              className="px-3.5 py-2 bg-paper hover:bg-cardcream text-ink border border-hairline rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-xs"
              title="Print Order Receipt"
            >
              <Printer className="w-3.5 h-3.5 text-forest" />
              <span>Bill / Invoice</span>
            </button>
          </div>
        </div>
      )}

      {/* PRINT RECEIPT MODAL */}
      {isPrintOpen && (
        <div className="print-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60 backdrop-blur-xs animate-fade-in">
          <div className="print-receipt-area bg-white text-black border border-hairline rounded-2xl p-6 max-w-md w-full font-mono text-xs space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="text-center space-y-1 pb-3 border-b border-dashed border-gray-400">
              <img
                src="/logo.jpeg"
                alt="Nissi Logo"
                className="w-12 h-12 rounded-full mx-auto mb-1.5 object-cover ring-1 ring-gray-300"
              />
              <h2 className="font-bold text-base tracking-wider uppercase">NISSI SUPER STORES</h2>
              <p className="text-[10px] text-gray-600">
                Kirana at Delivery Speed • {activeOrder.pincode ? `Zone PIN ${activeOrder.pincode}` : 'Neighborhood Express'}
              </p>
              <p className="text-[9px] text-gray-500">Customer Dispatch Receipt</p>
              <p className="text-[10px] font-bold mt-1">ORDER #{activeOrder.id} ({activeOrder.deliveryType})</p>
            </div>

            <div className="text-[11px] space-y-0.5 pb-2 border-b border-dashed border-gray-400">
              <p><strong>Customer:</strong> {activeOrder.customerName || 'Customer'}</p>
              <p><strong>Phone:</strong> {activeOrder.phone || ''}</p>
              <p><strong>Address:</strong> {activeOrder.address || ''}</p>
              <p><strong>Placed:</strong> {activeOrder.placedAt || 'Today'}</p>
              <p className="text-forest font-bold"><strong>HANDOVER:</strong> Direct Doorstep Delivery</p>
            </div>

            <div className="space-y-1 py-1 border-b border-dashed border-gray-400 text-[11px]">
              <div className="flex justify-between font-bold pb-1">
                <span>ITEM</span>
                <span>AMT</span>
              </div>
              {(activeOrder.items || []).map((it, idx) => (
                <div key={idx} className="flex justify-between">
                  <span className="truncate max-w-[220px]">{it.quantity}x {resolveItemName(it)}{it.unit ? ` (${it.unit})` : ''}</span>
                  <span>₹{it.quantity * it.price}</span>
                </div>
              ))}
            </div>

            <div className="space-y-1 text-[11px] pb-2 border-b border-dashed border-gray-400">
              <div className="flex justify-between">
                <span>Subtotal:</span>
                <span>₹{activeOrder.subtotal}</span>
              </div>
              {activeOrder.discountAmount > 0 && (
                <div className="flex justify-between text-green-700">
                  <span>Coupon Discount:</span>
                  <span>-₹{activeOrder.discountAmount}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Delivery Fee:</span>
                <span>₹{activeOrder.deliveryFee || 0}</span>
              </div>
              {Number(activeOrder.emergencyFee || 0) > 0 && (
                <div className="flex justify-between text-red-700 font-semibold">
                  <span>Emergency Delivery Fee:</span>
                  <span>+₹{activeOrder.emergencyFee}</span>
                </div>
              )}
              {(() => {
                const gst = computeGstBreakdown(activeOrder.items || [], products);
                return (
                  <div className="pt-1 mt-1 border-t border-dotted border-gray-300 text-[10px] text-gray-700 space-y-0.5">
                    <div className="flex justify-between">
                      <span>Taxable Value (Excl. GST):</span>
                      <span>₹{gst.taxableSubtotal}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>CGST + SGST (Incl.):</span>
                      <span>₹{gst.cgst} + ₹{gst.sgst} = ₹{gst.totalTax}</span>
                    </div>
                  </div>
                );
              })()}
              <div className="flex justify-between font-bold text-sm pt-1 border-t border-gray-400">
                <span>TOTAL PAYABLE:</span>
                <span>₹{activeOrder.totalAmount}</span>
              </div>
              <div className="text-[10px] text-gray-600 space-y-0.5 pt-0.5">
                <p>Payment: {activeOrder.paymentMethod || 'COD'}</p>
                <p>
                  Status:{' '}
                  {activeOrder.paymentStatus === 'Paid'
                    ? 'PAID ONLINE (VERIFIED)'
                    : activeOrder.paymentStatus?.includes('Verification Pending')
                    ? 'UTR SUBMITTED (VERIFYING)'
                    : 'UNPAID / COLLECT ON DELIVERY'}
                </p>
                {activeOrder.utr && <p>UTR / Ref: {activeOrder.utr}</p>}
                <p>UPI Payee: {activeOrder.upiId || PAYMENT_CONFIG?.upiId || 'abicharan07@axl'}</p>
              </div>
            </div>

            <div className="text-center pt-2 space-y-1">
              <div className="flex justify-center items-end h-8 gap-0.5">
                {[4, 2, 6, 3, 8, 2, 5, 2, 7, 3, 5, 2, 8, 3, 6, 2, 4, 3, 7, 2, 5, 4, 6].map((h, i) => (
                  <div key={i} className="bg-black w-1" style={{ height: `${h * 4}px` }} />
                ))}
              </div>
              <span className="text-[9px] text-gray-500 tracking-widest font-mono">*{activeOrder.id}*</span>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-gray-300 print:hidden font-sans">
              <button
                onClick={() => setIsPrintOpen(false)}
                className="px-3 py-1.5 bg-gray-200 hover:bg-gray-300 text-black rounded-lg text-xs font-semibold"
              >
                Close
              </button>
              <button
                onClick={() => window.print()}
                className="px-4 py-1.5 bg-black text-white hover:bg-gray-800 rounded-lg text-xs font-bold flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Bill</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TRACKING VIEW QR PAYMENT MODAL */}
      {isPayQrOpen && (
        <div className="fixed inset-0 z-50 bg-ink/75 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full text-center space-y-4 shadow-2xl relative border border-hairline animate-scale-up">
            <button
              type="button"
              onClick={() => setIsPayQrOpen(false)}
              className="absolute right-4 top-4 w-8 h-8 rounded-full bg-cardcream hover:bg-paper text-ink flex items-center justify-center border border-hairline transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <div>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-forest/10 text-forest border border-forest/20">
                {qrMode === 'dynamic' ? 'Dynamic Amount QR' : 'Official PhonePe Standee'}
              </span>
              <h3 className="font-serif font-bold text-lg text-ink mt-1">
                {activeOrder.paymentStatus === 'Paid' ? 'Payment Verified' : `Scan & Pay ₹${activeOrder.totalAmount}`}
              </h3>
              <p className="text-xs text-ink-soft">Order #{activeOrder.id} • {activeOrder.upiId || PAYMENT_CONFIG?.upiId || 'abicharan07@axl'}</p>
            </div>

            {/* QR View Mode Toggle */}
            <div className="flex items-center justify-between bg-cardcream p-1 rounded-xl border border-hairline text-xs">
              <button
                type="button"
                onClick={() => setQrMode('dynamic')}
                className={`flex-1 py-1 px-2 rounded-lg font-bold text-[11px] transition-all ${
                  qrMode === 'dynamic' ? 'bg-forest text-paper shadow-2xs' : 'text-ink-soft hover:text-ink'
                }`}
              >
                Auto-Amount QR
              </button>
              <button
                type="button"
                onClick={() => setQrMode('merchant')}
                className={`flex-1 py-1 px-2 rounded-lg font-bold text-[11px] transition-all ${
                  qrMode === 'merchant' ? 'bg-forest text-paper shadow-2xs' : 'text-ink-soft hover:text-ink'
                }`}
              >
                Official Standee
              </button>
            </div>

            <div className="p-3 bg-cardcream/50 rounded-2xl border border-hairline flex items-center justify-center">
              {qrMode === 'dynamic' ? (
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=10&data=${encodeURIComponent(
                    PAYMENT_CONFIG?.generateUpiUri
                      ? PAYMENT_CONFIG.generateUpiUri(activeOrder.totalAmount, activeOrder.id)
                      : `upi://pay?pa=${activeOrder.upiId || 'abicharan07@axl'}&pn=Nissi%20Super%20Stores&am=${activeOrder.totalAmount}&cu=INR&tn=Order%20${activeOrder.id}`
                  )}`}
                  alt={`Scan to Pay ₹${activeOrder.totalAmount}`}
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = PAYMENT_CONFIG?.qrCodeUrl || '/payment-qr.jpeg';
                  }}
                  className="w-64 h-64 object-contain rounded-xl shadow-xs"
                />
              ) : (
                <img
                  src={PAYMENT_CONFIG?.qrCodeUrl || '/payment-qr.jpeg'}
                  alt="Full Payment QR"
                  className="w-64 h-64 object-contain rounded-xl shadow-xs"
                />
              )}
            </div>

            {/* Proof Preview if available */}
            {activeOrder.paymentProof && (
              <div className="p-2.5 bg-cardcream rounded-xl border border-hairline text-left flex items-center gap-2">
                <img src={activeOrder.paymentProof} alt="Uploaded Proof" className="w-10 h-10 rounded-lg object-cover border" />
                <div className="text-[11px]">
                  <span className="font-bold text-ink block">Uploaded Screenshot Proof</span>
                  <span className="text-forest">Submitted with Order</span>
                </div>
              </div>
            )}

            <div className="space-y-2">
              {activeOrder.paymentStatus !== 'Paid' && (
                <a
                  href={
                    PAYMENT_CONFIG?.generateUpiUri
                      ? PAYMENT_CONFIG.generateUpiUri(activeOrder.totalAmount, activeOrder.id)
                      : `upi://pay?pa=${activeOrder.upiId || 'abicharan07@axl'}&pn=Nissi%20Super%20Stores&am=${activeOrder.totalAmount}&cu=INR&tn=Order%20${activeOrder.id}`
                  }
                  className="w-full py-2.5 bg-forest hover:bg-forest-soft text-paper font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-xs"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Open Any UPI App (Pay ₹{activeOrder.totalAmount})</span>
                </a>
              )}
              <div className="flex items-center justify-between px-3 py-2 font-mono text-xs font-bold text-forest bg-forest/5 rounded-xl border border-forest/20">
                <span className="truncate">{activeOrder.upiId || PAYMENT_CONFIG?.upiId || 'abicharan07@axl'}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(activeOrder.upiId || PAYMENT_CONFIG?.upiId || 'abicharan07@axl');
                    setCopiedUpi(true);
                    setTimeout(() => setCopiedUpi(false), 2000);
                  }}
                  className="px-2.5 py-1 bg-white rounded-lg border border-hairline text-[10px] font-sans font-bold text-ink hover:text-forest transition-colors shrink-0 ml-2"
                >
                  {copiedUpi ? 'Copied!' : 'Copy'}
                </button>
              </div>

              {activeOrder.paymentStatus !== 'Paid' && (
                <div className="p-3 bg-cardcream rounded-2xl border border-hairline text-center space-y-1">
                  <p className="text-xs font-bold text-ink">
                    🛵 Pay at Doorstep
                  </p>
                  <p className="text-[11px] text-ink-soft leading-relaxed">
                    Our delivery rider will present the official store scanner on their phone upon arrival to collect <strong className="text-forest font-mono">₹{activeOrder.totalAmount}</strong>.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
