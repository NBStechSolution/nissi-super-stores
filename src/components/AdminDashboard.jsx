import React, { useState, useRef } from 'react';
import {
  Package,
  ShoppingBag,
  Truck,
  Store,
  BarChart3,
  Zap,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Plus,
  Minus,
  FileText,
  X,
  Eye,
  Search,
  RotateCcw,
  Pencil,
  Trash2,
  Printer,
  Volume2,
  Upload,
  Image as ImageIcon,
  ArrowLeft,
  Copy,
  Megaphone,
  Calendar,
  Smartphone,
  Pause,
  Play,
  MapPin,
  Banknote
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';
import { useStore } from '../context/StoreContext';
import { compressImage } from '../utils/imageCompressor';
import { CATEGORIES } from '../data/mockData';
import {
  buildOrdersCsv,
  computeSalesAnalytics,
  computeGstBreakdown,
  buildDueMorningSubscriptions,
  computeRiderCollectionSummary,
  toLocalDateIso
} from '../utils/storeHelpers';
import EmergencySlaBadge from './EmergencySlaBadge';

const QUICK_UNITS = ['1 kg', '500 g', '250 g', '100 g', '1 L', '500 ml', '1 Pack', '1 Pc', '6 Pcs'];

export default function AdminDashboard() {
  const {
    isStoreOpen,
    setIsStoreOpen,
    updateStoreSettings,
    isHolidayClosed,
    setIsHolidayClosed,
    holidayReason,
    setHolidayReason,
    emergencyAvailable,
    setEmergencyAvailable,
    staffAvailable,
    setStaffAvailable,
    normalWindow,
    setNormalWindow,
    products,
    updateProductStock,
    addNewProduct,
    editProduct,
    duplicateProduct,
    setProductToDelete,
    storeAnnouncement,
    setStoreAnnouncement,
    playEmergencyChime,
    resetProductsToDefault,
    orders,
    riders,
    assignOrderToRider,
    subscriptions,
    toggleSubscriptionStatus,
    cancelSubscription,
    utilityTransactions,
    updateUtilityTransactionStatus,
    updateOrderStatus,
    updateOrderPaymentStatus,
    deliveryZones,
    enforceDeliveryZones,
    saveDeliveryZone,
    deleteDeliveryZone,
    dispatchDueMorningSubscriptions,
    riderSettlements,
    settleRiderCollection,
    uploadProductImage,
    setActiveView,
    setSelectedCategory
  } = useStore();

  const [activeTab, setActiveTab] = useState('orders');
  const [downloadNotice, setDownloadNotice] = useState(false);
  const [isAddProductOpen, setIsAddProductOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [printOrder, setPrintOrder] = useState(null);
  const [productAddedToast, setProductAddedToast] = useState(null);
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventoryCategory, setInventoryCategory] = useState('all');
  const [orderStatusFilter, setOrderStatusFilter] = useState('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [draftAnnouncementText, setDraftAnnouncementText] = useState(null);
  const [announcementSavedToast, setAnnouncementSavedToast] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [draftNormalWindow, setDraftNormalWindow] = useState(null);
  const [isSubmittingProduct, setIsSubmittingProduct] = useState(false);
  const [updatingUtilityId, setUpdatingUtilityId] = useState(null);
  const [adminAlert, setAdminAlert] = useState(null);
  const [draftHolidayReason, setDraftHolidayReason] = useState(null);
  const [failedThumbIds, setFailedThumbIds] = useState({});
  const [isDispatchingSubs, setIsDispatchingSubs] = useState(false);
  const [settlingKey, setSettlingKey] = useState(null);
  const [zoneForm, setZoneForm] = useState({
    pincode: '',
    areaName: '',
    deliveryFee: '10',
    freeDeliveryMin: '199',
    estimatedMins: '15',
    emergencyEnabled: true
  });

  const tomorrowDateObj = new Date();
  tomorrowDateObj.setDate(tomorrowDateObj.getDate() + 1);
  const tomorrowIso = toLocalDateIso(tomorrowDateObj);

  const showAdminAlert = (type, message) => {
    setAdminAlert({ type, message });
    setTimeout(() => {
      setAdminAlert((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  };

  const holidayReasonInput = draftHolidayReason ?? (holidayReason || '');
  const announcementText = draftAnnouncementText ?? (storeAnnouncement?.text || '');
  const normalWindowInput = draftNormalWindow ?? (normalWindow || 'Normal 2:15–5:15 PM');

  const fileInputRef = useRef(null);
  const [imageInputTab, setImageInputTab] = useState('upload'); // 'upload' | 'url'

  const initialFormState = {
    name: '',
    nameTe: '',
    category: 'grocery',
    price: '',
    mrp: '',
    costPrice: '',
    gstRate: '0',
    hsnCode: '',
    unit: '1 kg',
    stock: '25',
    lowStockThreshold: '5',
    badge: 'New Arrival',
    description: '',
    image2D: '',
    fallbackEmoji: '🌾',
    variants: []
  };

  const [formData, setFormData] = useState(initialFormState);
  const [formError, setFormError] = useState('');

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setFormError('Please select a valid image file (PNG, JPG, WEBP).');
      return;
    }

    try {
      const compressed = await compressImage(file, 600, 600, 0.82);
      const uploadedUrl = uploadProductImage
        ? await uploadProductImage(compressed, formData.name || editingProduct?.id || 'product')
        : null;
      setFormData((prev) => ({ ...prev, image2D: uploadedUrl || compressed }));
      setFormError('');
    } catch (err) {
      setFormError('Could not process image file.');
      console.warn('Image compression error:', err);
    }
  };

  const handleCreateProduct = async (e) => {
    e.preventDefault();
    if (isSubmittingProduct) return;

    if (!formData.name.trim()) {
      setFormError('Product title in English is required.');
      return;
    }
    const priceNum = parseFloat(formData.price);
    if (isNaN(priceNum) || priceNum <= 0) {
      setFormError('Please enter a valid selling price (e.g. 50).');
      return;
    }
    const mrpNum = parseFloat(formData.mrp) || priceNum;
    if (mrpNum < priceNum) {
      setFormError('MRP cannot be lower than the selling price.');
      return;
    }
    const costNum = parseFloat(formData.costPrice);
    const parsedCostPrice = Number.isFinite(costNum) && costNum >= 0 ? costNum : 0;
    const gstNum = parseFloat(formData.gstRate);
    const parsedGstRate = Number.isFinite(gstNum) && gstNum >= 0 ? gstNum : 0;

    const extraVariants = Array.isArray(formData.variants)
      ? formData.variants
          .filter((v) => String(v.unit || '').trim() && Number(v.price) >= 0)
          .map((v) => ({
            unit: String(v.unit).trim(),
            price: Number(v.price) || priceNum,
            mrp: Math.max(Number(v.price) || priceNum, Number(v.mrp) || Number(v.price) || priceNum),
            stock: Math.max(0, parseInt(v.stock, 10) || 0)
          }))
      : [];

    const combinedVariants = [
      {
        unit: formData.unit.trim() || '1 Unit',
        price: priceNum,
        mrp: mrpNum,
        stock: Math.max(0, parseInt(formData.stock, 10) || 0)
      },
      ...extraVariants.filter((ev) => ev.unit !== (formData.unit.trim() || '1 Unit'))
    ];

    setIsSubmittingProduct(true);
    setFormError('');
    try {
      if (editingProduct) {
        await editProduct(editingProduct.id, {
          ...formData,
          price: priceNum,
          mrp: mrpNum,
          costPrice: parsedCostPrice,
          gstRate: parsedGstRate,
          hsnCode: String(formData.hsnCode || '').trim(),
          stock: parseInt(formData.stock, 10) || 0,
          lowStockThreshold: parseInt(formData.lowStockThreshold, 10) || 5,
          variants: combinedVariants
        });
        setProductAddedToast({
          id: editingProduct.id,
          name: formData.name,
          category: formData.category,
          price: priceNum,
          isEdit: true
        });
      } else {
        const created = await addNewProduct({
          ...formData,
          price: priceNum,
          mrp: mrpNum,
          costPrice: parsedCostPrice,
          gstRate: parsedGstRate,
          hsnCode: String(formData.hsnCode || '').trim(),
          stock: parseInt(formData.stock, 10) || 0,
          lowStockThreshold: parseInt(formData.lowStockThreshold, 10) || 5,
          variants: combinedVariants
        });
        setProductAddedToast({
          id: created.id,
          name: created.name,
          category: created.category,
          price: created.price,
          isEdit: false
        });
      }

      setIsAddProductOpen(false);
      setEditingProduct(null);
      setFormData(initialFormState);
      setFormError('');
    } catch (err) {
      setFormError(err?.message || 'Could not save product. Please try again.');
    } finally {
      setIsSubmittingProduct(false);
    }
  };

  const handleOpenEdit = (p) => {
    setEditingProduct(p);
    const primaryUnit = p.unit || '1 kg';
    const extraVariants = Array.isArray(p.variants)
      ? p.variants
          .filter((v) => v.unit !== primaryUnit)
          .map((v) => ({
            unit: v.unit || '',
            price: String(v.price ?? ''),
            mrp: String(v.mrp ?? v.price ?? ''),
            stock: String(v.stock ?? 0)
          }))
      : [];
    setFormData({
      name: p.name || '',
      nameTe: p.nameTe || '',
      category: p.category || 'grocery',
      price: String(p.price ?? ''),
      mrp: String(p.mrp ?? p.price ?? ''),
      costPrice: p.costPrice ? String(p.costPrice) : '',
      gstRate: String(p.gstRate ?? 0),
      hsnCode: p.hsnCode || '',
      unit: primaryUnit,
      stock: String(p.stock ?? 20),
      lowStockThreshold: String(p.lowStockThreshold ?? 5),
      badge: p.badge || 'New Arrival',
      description: p.description || '',
      image2D: p.image2D || '',
      fallbackEmoji: p.fallbackEmoji || CATEGORIES.find((c) => c.id === p.category)?.icon || '🌾',
      variants: extraVariants
    });
    setImageInputTab(p.image2D?.startsWith('data:') || !p.image2D ? 'upload' : 'url');
    setFormError('');
    setIsAddProductOpen(true);
  };

  const handleOpenAddModal = () => {
    setEditingProduct(null);
    setFormData(initialFormState);
    setFormError('');
    setImageInputTab('upload');
    setIsAddProductOpen(true);
  };

  const totalRevenue = orders
    .filter((o) => o.status !== 'Cancelled')
    .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
  const activeDeliveriesCount = orders.filter(
    (o) => o.status !== 'Delivered' && o.status !== 'Cancelled'
  ).length;
  const lowStockCount = products.filter((p) => !p.isUtility && p.stock <= p.lowStockThreshold).length;
  const emergencyOrdersCount = orders.filter((o) => o.isEmergency).length;
  const salesTrendData = computeSalesAnalytics(orders, products);
  const totalProfit = Math.round(salesTrendData.reduce((sum, pt) => sum + Number(pt.profit || 0), 0));
  const morningDispatchPlan = buildDueMorningSubscriptions(subscriptions, tomorrowIso);
  const unsettledCollections = computeRiderCollectionSummary(orders, riders);
  const pendingUtilitiesCount = (utilityTransactions || []).filter(
    (t) => t.status !== 'Completed' && t.status !== 'Failed'
  ).length;
  const filteredOrders = orders.filter((ord) => {
    if (orderStatusFilter !== 'all' && ord.status !== orderStatusFilter) return false;
    if (!orderSearch.trim()) return true;
    const q = orderSearch.toLowerCase();
    const idMatch = (ord.id || '').toLowerCase().includes(q);
    const nameMatch = (ord.customerName || '').toLowerCase().includes(q);
    const phoneMatch = String(ord.phone || '').includes(q);
    const addrMatch = (ord.address || ord.deliveryAddress || '').toLowerCase().includes(q);
    return idMatch || nameMatch || phoneMatch || addrMatch;
  });

  const resolveItemName = (item) => {
    if (item.name) return item.name;
    const found = products.find((p) => p.id === (item.productId || item.id));
    return found?.name || item.unit || 'Kirana Item';
  };

  const handleExportCSV = () => {
    const csvContent = buildOrdersCsv(orders);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `nissi-orders-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setDownloadNotice(true);
    setTimeout(() => setDownloadNotice(false), 3000);
  };

  return (
    <div className="max-w-7xl mx-auto py-6 px-4 space-y-6">

      {/* Top Quick Navigation & Master Return Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-paper p-3.5 rounded-2xl border border-hairline shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setActiveView('home')}
            className="flex items-center gap-2 px-4 py-2 bg-forest hover:bg-forest/90 text-paper font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer group"
            title="Return to Customer Storefront"
          >
            <ArrowLeft className="w-4 h-4 stroke-[2.5] group-hover:-translate-x-0.5 transition-transform" />
            <span>Back to Customer Storefront</span>
          </button>

          <button
            onClick={() => setActiveView('staff')}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-cardcream hover:bg-hairline/60 text-ink font-semibold text-xs rounded-xl border border-hairline transition-colors"
            title="Switch to Delivery Staff / Rider View"
          >
            <Truck className="w-3.5 h-3.5 text-forest" />
            <span>Delivery Rider Queue</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-ink-soft bg-cardcream px-2.5 py-1.5 rounded-xl border border-hairline/80 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-forest" />
            <span>Admin Control Active</span>
          </span>
        </div>
      </div>

      {/* Admin Title & Master Quick Toggles */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-cardcream p-5 rounded-crate border border-hairline shadow-xs">
        <div>
          <h1 className="text-2xl font-serif font-bold text-ink flex items-center gap-2">
            <Store className="w-6 h-6 text-forest" />
            <span>Nissi Store Admin Center</span>
          </h1>
          <p className="text-xs text-ink-soft font-sans mt-0.5">
            Live inventory, emergency order priorities, holiday calendar, and delivery management.
          </p>
        </div>

        {/* Store Master Switches & Quick Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleOpenAddModal}
            className="px-3.5 py-2 bg-saffron-gradient text-ink border border-saffron-base/60 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm hover:brightness-105 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Add Product</span>
          </button>

          <button
            onClick={playEmergencyChime}
            className="px-3 py-2 bg-paper hover:bg-cardcream text-ink border border-hairline rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
            title="Test 15-min emergency order sound alert"
          >
            <Volume2 className="w-3.5 h-3.5 text-kumkum" />
            <span>Test Chime</span>
          </button>

          <button
            onClick={handleExportCSV}
            className="px-3 py-2 bg-paper text-ink border border-hairline rounded-xl text-xs font-semibold flex items-center gap-1 hover:bg-cardcream transition-colors"
          >
            <FileText className="w-3.5 h-3.5 text-forest" /> Export CSV
          </button>

          <button
            onClick={async () => {
              const nextValue = !isStoreOpen;
              setIsStoreOpen(nextValue);

              const saved = await updateStoreSettings({
                is_store_open: nextValue
              });

              if (!saved) {
                setIsStoreOpen(!nextValue);
                showAdminAlert('error', 'Unable to update store status. Please try again.');
              }
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 ${
              isStoreOpen
                ? 'bg-forest text-paper border-forest shadow-sm'
                : 'bg-kumkum text-paper border-kumkum shadow-sm'
            }`}
          >
            <span className={`w-2.5 h-2.5 rounded-full ${isStoreOpen ? 'bg-paper animate-pulse' : 'bg-paper'}`} />
            <span>Store: {isStoreOpen ? 'OPEN' : 'CLOSED'}</span>
          </button>

          <button
            onClick={async () => {
              const nextValue = !emergencyAvailable;
              setEmergencyAvailable(nextValue);

              const saved = await updateStoreSettings({
                emergency_available: nextValue
              });

              if (!saved) {
                setEmergencyAvailable(!nextValue);
                showAdminAlert('error', 'Unable to update emergency availability. Please try again.');
              }
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 ${
              emergencyAvailable
                ? 'bg-saffron-gradient text-ink border-saffron-base shadow-sm'
                : 'bg-paper text-ink-soft/50 border-hairline'
            }`}
          >
            <Zap className="w-3.5 h-3.5 fill-current" />
            <span>Emergency 15m: {emergencyAvailable ? 'ACTIVE' : 'PAUSED'}</span>
          </button>
        </div>
      </div>

      {/* Product Added Success Banner */}
      {productAddedToast && (
        <div className="p-4 bg-forest text-paper rounded-2xl text-xs font-semibold flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-md animate-fade-in">
          <div className="flex items-center gap-3">
            <span className="p-2 bg-paper/20 rounded-xl text-lg">🎉</span>
            <div>
              <p className="font-bold text-sm">
                {productAddedToast.isEdit
                  ? 'Product Updated & Synced to Live Website!'
                  : 'Product Added & Synced to Live Website!'}
              </p>
              <p className="text-paper/85 text-xs font-normal">
                "{productAddedToast.name}" is now live in the store catalog (₹{productAddedToast.price}). Customers can order it immediately.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setSelectedCategory(productAddedToast.category);
                setActiveView('home');
              }}
              className="px-3.5 py-1.5 bg-saffron-gradient text-ink font-bold rounded-xl text-xs flex items-center gap-1 hover:brightness-105 transition-all shadow-sm"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>View on Storefront →</span>
            </button>
            <button
              onClick={() => setProductAddedToast(null)}
              className="p-1 hover:bg-paper/20 rounded-lg text-paper/80 hover:text-paper"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {downloadNotice && (
        <div className="p-3 bg-forest/10 border border-forest/30 text-forest rounded-xl text-xs font-bold flex items-center gap-2 animate-fade-in">
          <CheckCircle2 className="w-4 h-4" />
          <span>Orders ledger exported and downloaded as CSV!</span>
        </div>
      )}

      {adminAlert && (
        <div
          className={`p-3 rounded-xl text-xs font-bold flex items-center justify-between gap-2 animate-fade-in border ${
            adminAlert.type === 'error'
              ? 'bg-kumkum/10 border-kumkum/30 text-kumkum'
              : 'bg-forest/10 border-forest/30 text-forest'
          }`}
        >
          <div className="flex items-center gap-2">
            {adminAlert.type === 'error' ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
            <span>{adminAlert.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setAdminAlert(null)}
            className="p-1 hover:bg-ink/10 rounded-lg cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPI Cards Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">

        {/* Card 1: Today's Orders */}
        <div className="bg-cardcream p-4 rounded-crate border border-hairline shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs text-ink-soft font-medium block mb-1">Today's Orders</span>
            <span className="font-serif font-bold text-2xl text-ink">{orders.length}</span>
            <span className="text-[11px] text-forest font-semibold block mt-1">
              {emergencyOrdersCount} Emergency Orders
            </span>
          </div>
          <div className="p-3 bg-forest/10 rounded-2xl text-forest">
            <ShoppingBag className="w-6 h-6" />
          </div>
        </div>

        {/* Card 2: Active Deliveries */}
        <div className="bg-cardcream p-4 rounded-crate border border-hairline shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs text-ink-soft font-medium block mb-1">Active Deliveries</span>
            <span className="font-serif font-bold text-2xl text-ink">{activeDeliveriesCount}</span>
            <span className="text-[11px] text-saffron-base font-bold block mt-1">
              Riders Dispatched
            </span>
          </div>
          <div className="p-3 bg-saffron-base/20 rounded-2xl text-ink">
            <Truck className="w-6 h-6" />
          </div>
        </div>

        {/* Card 3: Low Stock Count */}
        <div className="bg-cardcream p-4 rounded-crate border border-hairline shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs text-ink-soft font-medium block mb-1">Low Stock Alert</span>
            <span className="font-serif font-bold text-2xl text-kumkum">{lowStockCount}</span>
            <span className="text-[11px] text-kumkum font-semibold block mt-1">
              Requires Reorder
            </span>
          </div>
          <div className="p-3 bg-kumkum/10 rounded-2xl text-kumkum">
            <AlertTriangle className="w-6 h-6" />
          </div>
        </div>

        {/* Card 4: Revenue */}
        <div className="bg-cardcream p-4 rounded-crate border border-hairline shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs text-ink-soft font-medium block mb-1">Today's Revenue</span>
            <span className="font-serif font-bold text-2xl text-forest">₹{totalRevenue}</span>
            <span className="text-[11px] text-forest font-semibold block mt-1">
              Est. Gross Profit: ₹{totalProfit}
            </span>
          </div>
          <div className="p-3 bg-forest text-paper rounded-2xl">
            <TrendingUp className="w-6 h-6" />
          </div>
        </div>

      </div>

      {/* Main Content Layout with Left Nav */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

        {/* Left Navigation Bar */}
        <div className="lg:col-span-3 space-y-2">
          <div className="bg-cardcream p-3 rounded-crate border border-hairline space-y-1">

            <button
              onClick={() => setActiveTab('orders')}
              className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                activeTab === 'orders'
                  ? 'bg-forest text-paper shadow-sm'
                  : 'text-ink-soft hover:bg-paper'
              }`}
            >
              <ShoppingBag className="w-4 h-4" />
              <span>Orders Queue</span>
              {emergencyOrdersCount > 0 && (
                <span className="ml-auto px-2 py-0.5 bg-kumkum text-paper text-[10px] rounded-full font-bold">
                  {emergencyOrdersCount} Priority
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab('inventory')}
              className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                activeTab === 'inventory'
                  ? 'bg-forest text-paper shadow-sm'
                  : 'text-ink-soft hover:bg-paper'
              }`}
            >
              <Package className="w-4 h-4" />
              <span>Live Inventory ({products.length})</span>
              {lowStockCount > 0 && (
                <span className="ml-auto px-2 py-0.5 bg-saffron-base text-ink text-[10px] rounded-full font-bold">
                  {lowStockCount} Alert
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab('reports')}
              className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                activeTab === 'reports'
                  ? 'bg-forest text-paper shadow-sm'
                  : 'text-ink-soft hover:bg-paper'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>Sales Reports & Trends</span>
            </button>

            <button
              onClick={() => setActiveTab('status')}
              className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                activeTab === 'status'
                  ? 'bg-forest text-paper shadow-sm'
                  : 'text-ink-soft hover:bg-paper'
              }`}
            >
              <Store className="w-4 h-4" />
              <span>Shop Status & Holidays</span>
            </button>

            <button
              onClick={() => setActiveTab('announcement')}
              className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                activeTab === 'announcement'
                  ? 'bg-forest text-paper shadow-sm'
                  : 'text-ink-soft hover:bg-paper'
              }`}
            >
              <Megaphone className="w-4 h-4" />
              <span>Store Notice & Banner</span>
              {storeAnnouncement?.enabled && (
                <span className="ml-auto w-2 h-2 rounded-full bg-saffron-base animate-pulse" />
              )}
            </button>

            <button
              onClick={() => setActiveTab('subscriptions')}
              className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                activeTab === 'subscriptions'
                  ? 'bg-forest text-paper shadow-sm'
                  : 'text-ink-soft hover:bg-paper'
              }`}
            >
              <Calendar className="w-4 h-4" />
              <span>Morning Pass ({subscriptions.filter((s) => s.status === 'Active').length})</span>
            </button>

            <button
              onClick={() => setActiveTab('utilities')}
              className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                activeTab === 'utilities'
                  ? 'bg-forest text-paper shadow-sm'
                  : 'text-ink-soft hover:bg-paper'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              <span>Utility Desk</span>
              {pendingUtilitiesCount > 0 && (
                <span className="ml-auto bg-saffron-base text-ink px-2 py-0.5 rounded-full text-[10px] font-bold">
                  {pendingUtilitiesCount}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab('settlements')}
              className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                activeTab === 'settlements'
                  ? 'bg-forest text-paper shadow-sm'
                  : 'text-ink-soft hover:bg-paper'
              }`}
            >
              <Banknote className="w-4 h-4" />
              <span>Cash & UPI Settlements</span>
              {unsettledCollections.length > 0 && (
                <span className="ml-auto bg-forest/15 text-forest px-2 py-0.5 rounded-full text-[10px] font-bold">
                  {unsettledCollections.length}
                </span>
              )}
            </button>

          </div>
        </div>

        {/* Tab Panel Content */}
        <div className="lg:col-span-9">

          {/* TAB 1: ORDERS TABLE */}
          {activeTab === 'orders' && (
            <div className="bg-cardcream border border-hairline rounded-crate p-5 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif font-bold text-lg text-ink">Active Customer Orders</h2>
                  <span className="text-xs text-ink-soft">Emergency orders highlighted in red</span>
                </div>
                <span className="text-xs font-semibold text-forest bg-forest/10 px-2.5 py-1 rounded-xl">
                  {orders.length} total recorded
                </span>
              </div>

              {/* Order Filters & Search Bar */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                  {[
                    { id: 'all', label: `All (${orders.length})` },
                    { id: 'Placed', label: 'Placed' },
                    { id: 'Confirmed', label: 'Confirmed' },
                    { id: 'Preparing', label: 'Preparing' },
                    { id: 'Packed', label: 'Packed' },
                    { id: 'Out for Delivery', label: 'Out for Delivery' },
                    { id: 'Delivered', label: 'Delivered' },
                    { id: 'Cancelled', label: 'Cancelled' }
                  ].map((filterItem) => (
                    <button
                      key={filterItem.id}
                      onClick={() => setOrderStatusFilter(filterItem.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                        orderStatusFilter === filterItem.id
                          ? 'bg-forest text-paper shadow-xs'
                          : 'bg-paper text-ink-soft hover:bg-cardcream border border-hairline'
                      }`}
                    >
                      {filterItem.label}
                    </button>
                  ))}
                </div>

                <div className="relative">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-soft/60" />
                  <input
                    type="text"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="Search by customer name, phone, order ID, or address..."
                    className="w-full pl-9 pr-14 py-2 bg-paper rounded-xl text-xs text-ink border border-hairline focus:outline-none focus:border-forest"
                  />
                  {orderSearch && (
                    <button
                      onClick={() => setOrderSearch('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-soft hover:text-ink font-semibold"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-paper border-b border-hairline text-ink-soft font-semibold">
                    <tr>
                      <th className="p-3">Order ID</th>
                      <th className="p-3">Customer</th>
                      <th className="p-3">Type</th>
                      <th className="p-3">Items</th>
                      <th className="p-3">Amount</th>
                      <th className="p-3">Payment</th>
                      <th className="p-3">Rider</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline/50">
                    {filteredOrders.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="p-8 text-center text-ink-soft">
                          No orders match the selected filter or search query.
                        </td>
                      </tr>
                    ) : (
                      filteredOrders.map((ord) => (
                      <tr
                        key={ord.id}
                        className={`transition-colors ${
                          ord.isEmergency
                            ? 'bg-kumkum/10 font-medium'
                            : 'hover:bg-paper/60'
                        }`}
                      >
                        <td className="p-3 font-mono font-bold text-ink">
                          #{ord.id}
                        </td>
                        <td className="p-3">
                          <span className="font-semibold block text-ink">{ord.customerName || 'Customer'}</span>
                          <span className="text-[10px] text-ink-soft/70 font-mono block">{ord.phone || ''}</span>
                          {(ord.address || ord.deliveryAddress) && (
                            <span
                              className="text-[10px] text-ink-soft/75 block truncate max-w-[180px]"
                              title={ord.address || ord.deliveryAddress}
                            >
                              {ord.address || ord.deliveryAddress}
                            </span>
                          )}
                        </td>
                        <td className="p-3">
                          {ord.isEmergency ? (
                            <div className="space-y-1">
                              <span className="px-2 py-0.5 bg-kumkum text-paper rounded-full text-[10px] font-bold inline-flex items-center gap-1">
                                <Zap className="w-3 h-3 fill-paper" /> Emergency
                              </span>
                              <div>
                                <EmergencySlaBadge
                                  isEmergency={ord.isEmergency}
                                  status={ord.status}
                                  createdAt={ord.createdAt}
                                  compact
                                />
                              </div>
                            </div>
                          ) : (
                            <span className="px-2 py-0.5 bg-forest/10 text-forest rounded-full text-[10px] font-semibold">
                              Normal
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-ink-soft">
                          {(ord.items || []).map((i) => `${i.quantity || 1}x ${resolveItemName(i)}${i.unit ? ` (${i.unit})` : ''}`).join(', ')}
                        </td>
                        <td className="p-3 font-mono font-bold text-forest">
                          ₹{ord.totalAmount}
                        </td>
                        <td className="p-3">
                          <div className="space-y-0.5">
                            <span className="block font-medium text-ink truncate max-w-[130px]">{ord.paymentMethod || 'COD'}</span>
                            {ord.paymentStatus === 'Paid' ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-forest bg-forest/10 px-2 py-0.5 rounded-full">
                                ✓ Paid
                              </span>
                            ) : (
                              <button
                                onClick={async () => {
                                  const ok = await updateOrderPaymentStatus(ord.id, 'Paid');
                                  if (!ok) {
                                    showAdminAlert('error', `Could not mark order #${ord.id} as Paid.`);
                                  }
                                }}
                                className="inline-flex items-center gap-1 text-[10px] font-bold text-ink bg-saffron-base/30 hover:bg-saffron-base/50 px-2 py-0.5 rounded-full transition-colors cursor-pointer"
                                title="Click to mark payment as collected"
                              >
                                <span>{ord.paymentStatus?.includes('Unpaid') ? 'Mark Paid' : ord.paymentStatus || 'Mark Paid'}</span>
                              </button>
                            )}
                            {ord.utr && <span className="block font-mono text-[9px] text-ink-soft truncate">Ref: {ord.utr}</span>}
                          </div>
                        </td>
                        <td className="p-3">
                          {riders.length > 0 ? (
                            <select
                              value={ord.assignedRiderId || ''}
                              onChange={async (e) => {
                                if (!e.target.value) return;
                                const ok = await assignOrderToRider(ord.id, e.target.value);
                                if (!ok) {
                                  showAdminAlert('error', `Unable to assign rider to order #${ord.id}.`);
                                }
                              }}
                              className="p-1.5 bg-paper rounded-lg border border-hairline text-[11px] font-medium max-w-[130px] focus:outline-none"
                            >
                              <option value="">{ord.assignedRider || 'Assign Rider'}</option>
                              {riders.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name} ({r.status})
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-[11px] text-ink-soft">
                              {ord.assignedRider || 'Unassigned'}
                            </span>
                          )}
                        </td>
                        <td className="p-3">
                          <span className="px-2.5 py-1 bg-paper border border-hairline rounded-lg font-semibold text-ink">
                            {ord.status}
                          </span>
                        </td>
                        <td className="p-3">
                          <div className="flex items-center gap-2">
                            <select
                              value={ord.status}
                              onChange={async (e) => {
                                const res = await updateOrderStatus(ord.id, e.target.value);
                                if (res && res.ok === false) {
                                  showAdminAlert('error', res.error || `Could not update order #${ord.id} status.`);
                                }
                              }}
                              className="p-1.5 bg-paper rounded-lg border border-hairline text-[11px] font-semibold focus:outline-none"
                            >
                              <option value="Placed">Placed</option>
                              <option value="Confirmed">Confirmed</option>
                              <option value="Preparing">Preparing</option>
                              <option value="Packed">Packed</option>
                              <option value="Out for Delivery">Out for Delivery</option>
                              <option value="Delivered">Delivered</option>
                              <option value="Cancelled">Cancelled</option>
                            </select>
                            <button
                              onClick={() => setPrintOrder(ord)}
                              className="p-1.5 bg-paper hover:bg-cardcream border border-hairline rounded-lg text-ink-soft hover:text-ink transition-colors"
                              title="Print Thermal Packing Slip"
                            >
                              <Printer className="w-3.5 h-3.5 text-forest" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: INVENTORY STOCK MANAGEMENT */}
          {activeTab === 'inventory' && (
            <div className="bg-cardcream border border-hairline rounded-crate p-5 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif font-bold text-lg text-ink">Inventory Stock Management</h2>
                  <span className="text-xs text-ink-soft">
                    {products.length} products listed • Live storefront synchronization active
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleOpenAddModal}
                    className="px-3.5 py-1.5 bg-forest text-paper rounded-xl text-xs font-bold flex items-center gap-1.5 hover:bg-forest/90 transition-all shadow-xs"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" /> Add Product
                  </button>
                  <button
                    onClick={() => setShowResetConfirm(true)}
                    className="px-2.5 py-1.5 bg-paper text-ink-soft hover:text-ink border border-hairline rounded-xl text-[11px] font-semibold flex items-center gap-1 transition-colors"
                    title="Reset to default mock products"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset
                  </button>
                </div>
              </div>

              {/* Reset Catalog Warning Modal */}
              {showResetConfirm && (
                <div className="p-3 bg-kumkum/10 border border-kumkum/30 text-kumkum rounded-xl text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                  <span>Restore default mock catalog and remove added items?</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        resetProductsToDefault();
                        setShowResetConfirm(false);
                      }}
                      className="px-2.5 py-1 bg-kumkum text-paper rounded-lg font-bold"
                    >
                      Confirm Reset
                    </button>
                    <button
                      onClick={() => setShowResetConfirm(false)}
                      className="px-2.5 py-1 bg-paper text-ink border border-hairline rounded-lg font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Category Filter Chips (Synced with actual storefront CATEGORIES) */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() => setInventoryCategory(cat.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                      inventoryCategory === cat.id
                        ? 'bg-forest text-paper shadow-xs'
                        : 'bg-paper text-ink-soft hover:bg-cardcream border border-hairline'
                    }`}
                  >
                    {cat.id === 'all' ? `All Products (${products.length})` : `${cat.icon} ${cat.name}`}
                  </button>
                ))}
              </div>

              {/* Filter Inventory by Name */}
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-soft/60" />
                <input
                  type="text"
                  value={inventorySearch}
                  onChange={(e) => setInventorySearch(e.target.value)}
                  placeholder="Filter inventory by product name or keywords..."
                  className="w-full pl-9 pr-14 py-2 bg-paper rounded-xl text-xs text-ink border border-hairline focus:outline-none focus:border-forest"
                />
                {inventorySearch && (
                  <button
                    onClick={() => setInventorySearch('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-soft hover:text-ink font-semibold"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {products
                  .filter((p) => {
                    if (!p) return false;
                    if (inventoryCategory !== 'all' && p.category !== inventoryCategory) return false;
                    if (!inventorySearch.trim()) return true;
                    const q = inventorySearch.toLowerCase();
                    const nameStr = (p.name || '').toLowerCase();
                    const catStr = (p.category || '').toLowerCase();
                    const nameTeStr = (p.nameTe || '').toLowerCase();
                    return nameStr.includes(q) || catStr.includes(q) || nameTeStr.includes(q);
                  })
                  .map((p) => {
                    let barColor = 'bg-forest';
                    if (p.stock === 0) barColor = 'bg-kumkum';
                    else if (p.stock <= p.lowStockThreshold) barColor = 'bg-saffron-base';

                    const maxVal = Math.max(30, p.stock + 10);
                    const fillPct = Math.min(100, (p.stock / maxVal) * 100);

                    return (
                      <div key={p.id} className="p-4 bg-paper border border-hairline rounded-2xl space-y-3 shadow-xs">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="w-12 h-12 rounded-xl bg-cardcream border border-hairline/70 overflow-hidden flex items-center justify-center shrink-0">
                              {p.image2D && !failedThumbIds[p.id] ? (
                                <img
                                  src={p.image2D}
                                  alt={p.name}
                                  className="w-full h-full object-cover"
                                  onError={() =>
                                    setFailedThumbIds((prev) => ({ ...prev, [p.id]: true }))
                                  }
                                />
                              ) : (
                                <span className="text-xl">{p.fallbackEmoji || '🛒'}</span>
                              )}
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-serif font-semibold text-sm text-ink line-clamp-1">{p.name}</span>
                                {p.stock === 0 ? (
                                  <span className="px-1.5 py-0.5 bg-kumkum/15 text-kumkum text-[9px] font-bold rounded-md">Out of Stock</span>
                                ) : p.stock <= p.lowStockThreshold ? (
                                  <span className="px-1.5 py-0.5 bg-saffron-base/25 text-ink text-[9px] font-bold rounded-md">Low Stock</span>
                                ) : (
                                  <span className="px-1.5 py-0.5 bg-forest/15 text-forest text-[9px] font-bold rounded-md">In Stock</span>
                                )}
                              </div>
                              <span className="text-[10px] text-ink-soft capitalize">
                                ₹{p.price} {p.mrp > p.price && <span className="line-through text-[9px] opacity-70">₹{p.mrp}</span>} • {p.unit} • {p.category}
                              </span>
                            </div>
                          </div>
                          <span className="text-xs font-mono font-bold shrink-0">{p.stock} units</span>
                        </div>

                        <div className="w-full h-2 bg-hairline/50 rounded-full overflow-hidden">
                          <div
                            className={`h-full ${barColor} transition-all duration-300`}
                            style={{ width: `${fillPct}%` }}
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-hairline/40">
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => handleOpenEdit(p)}
                              className="px-2 py-1 bg-cardcream hover:bg-forest/10 hover:text-forest border border-hairline rounded-lg text-[10px] font-semibold flex items-center gap-1 transition-colors"
                            >
                              <Pencil className="w-3 h-3" /> Edit
                            </button>
                            <button
                              onClick={async () => {
                                const cloned = await duplicateProduct(p.id);
                                if (cloned) {
                                  setProductAddedToast({
                                    id: cloned.id,
                                    name: cloned.name,
                                    category: cloned.category,
                                    price: cloned.price,
                                    isEdit: false
                                  });
                                }
                              }}
                              className="px-2 py-1 bg-cardcream hover:bg-forest/10 hover:text-forest border border-hairline rounded-lg text-[10px] font-semibold flex items-center gap-1 transition-colors"
                              title="Duplicate / Clone product as a variation"
                            >
                              <Copy className="w-3 h-3" /> Clone
                            </button>
                            <button
                              onClick={() => setProductToDelete(p)}
                              className="px-2 py-1 bg-cardcream hover:bg-kumkum/10 hover:text-kumkum border border-hairline rounded-lg text-[10px] font-semibold flex items-center gap-1 transition-colors"
                            >
                              <Trash2 className="w-3 h-3" /> Delete
                            </button>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => updateProductStock(p.id, p.stock + 5)}
                              className="px-1.5 py-1 bg-cardcream hover:bg-forest/15 hover:text-forest border border-hairline rounded-md text-[10px] font-bold text-ink transition-colors"
                              title="Add 5 to stock"
                            >
                              +5
                            </button>
                            <button
                              onClick={() => updateProductStock(p.id, p.stock + 10)}
                              className="px-1.5 py-1 bg-cardcream hover:bg-forest/15 hover:text-forest border border-hairline rounded-md text-[10px] font-bold text-ink transition-colors"
                              title="Add 10 to stock"
                            >
                              +10
                            </button>
                            <button
                              onClick={() => updateProductStock(p.id, p.stock - 1)}
                              className="p-1 bg-cardcream hover:bg-hairline/50 rounded-md text-ink"
                              title="Decrease stock by 1"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <input
                              type="number"
                              value={p.stock}
                              onChange={(e) => updateProductStock(p.id, e.target.value)}
                              className="w-11 text-center p-1 bg-cardcream border border-hairline text-xs font-mono font-bold rounded-md"
                            />
                            <button
                              onClick={() => updateProductStock(p.id, p.stock + 1)}
                              className="p-1 bg-cardcream hover:bg-hairline/50 rounded-md text-ink"
                              title="Increase stock by 1"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* TAB 3: RECHARTS SALES REPORTS & TRENDS (LIVE FROM ORDERS) */}
          {activeTab === 'reports' && (
            <div className="space-y-6">
              {salesTrendData.length === 0 ? (
                <div className="bg-cardcream border border-hairline rounded-crate p-10 text-center space-y-2">
                  <BarChart3 className="w-8 h-8 text-forest/60 mx-auto" />
                  <h3 className="font-serif font-bold text-base text-ink">No Order Analytics Yet</h3>
                  <p className="text-xs text-ink-soft">
                    Live hourly revenue and emergency delivery breakdowns will populate automatically as orders arrive.
                  </p>
                </div>
              ) : (
                <>
                  <div className="bg-cardcream border border-hairline rounded-crate p-5 shadow-xs space-y-3">
                    <h2 className="font-serif font-bold text-lg text-ink">Live Hourly Sales & Revenue Trend</h2>
                    <p className="text-xs text-ink-soft">Calculated directly from {orders.length} recorded order(s) (excluding cancelled)</p>

                    <div className="w-full h-64 pt-4">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={salesTrendData}>
                          <defs>
                            <linearGradient id="colorRev" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#123027" stopOpacity={0.8} />
                              <stop offset="95%" stopColor="#123027" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#D8CDB8" />
                          <XAxis dataKey="time" stroke="#12231B" fontSize={11} />
                          <YAxis stroke="#12231B" fontSize={11} />
                          <Tooltip
                            contentStyle={{ backgroundColor: '#F6F7F1', borderColor: '#D8CDB8', borderRadius: '12px' }}
                          />
                          <Area type="monotone" dataKey="revenue" name="Revenue (₹)" stroke="#123027" fillOpacity={1} fill="url(#colorRev)" />
                          <Area type="monotone" dataKey="profit" name="Est. Gross Profit (₹)" stroke="#D97706" fillOpacity={0} strokeDasharray="4 4" />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="bg-cardcream border border-hairline rounded-crate p-5 shadow-xs space-y-3">
                    <h2 className="font-serif font-bold text-lg text-ink">Emergency 15-Min Delivery Breakdown</h2>
                    <p className="text-xs text-ink-soft">Live Emergency vs Total Orders volume</p>

                    <div className="w-full h-60 pt-4">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={salesTrendData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#D8CDB8" />
                          <XAxis dataKey="time" stroke="#12231B" fontSize={11} />
                          <YAxis stroke="#12231B" fontSize={11} />
                          <Tooltip
                            contentStyle={{ backgroundColor: '#F6F7F1', borderColor: '#D8CDB8', borderRadius: '12px' }}
                          />
                          <Bar dataKey="orders" fill="#123027" radius={[6, 6, 0, 0]} name="Total Orders" />
                          <Bar dataKey="emergency" fill="#B23A30" radius={[6, 6, 0, 0]} name="Emergency Orders" />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 4: SHOP STATUS & HOLIDAYS */}
          {activeTab === 'status' && (
            <div className="bg-cardcream border border-hairline rounded-crate p-5 shadow-xs space-y-6">
              <h2 className="font-serif font-bold text-lg text-ink">Shop Operating Hours & Holiday Management</h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                {/* Store Schedule & Holiday Override Panel */}
                <div className="p-4 bg-paper border border-hairline rounded-2xl space-y-3">
                  <h3 className="font-semibold text-ink font-serif text-sm">Holiday & Closure Settings</h3>
                  
                  <div className="space-y-2.5">
                    <label className="flex items-center justify-between text-ink">
                      <span>Enable Holiday Closure Override</span>
                      <input
                        type="checkbox"
                        checked={isHolidayClosed}
                        onChange={async (e) => {
                          const nextValue = e.target.checked;
                          const previousValue = isHolidayClosed;
                          setIsHolidayClosed(nextValue);
                          const saved = await updateStoreSettings({ is_holiday_closed: nextValue });
                          if (!saved) {
                            setIsHolidayClosed(previousValue);
                            showAdminAlert('error', 'Unable to update holiday closure. Please try again.');
                          }
                        }}
                        className="accent-kumkum w-4 h-4"
                      />
                    </label>

                    <div>
                      <label className="block font-semibold text-ink-soft mb-1">Temporary Closure Reason</label>
                      <input
                        type="text"
                        value={holidayReasonInput}
                        onChange={(e) => setDraftHolidayReason(e.target.value)}
                        onBlur={async (e) => {
                          const val = e.target.value.trim();
                          setHolidayReason(val);
                          setDraftHolidayReason(null);
                          const saved = await updateStoreSettings({ holiday_reason: val });
                          if (!saved) {
                            showAdminAlert('error', 'Unable to save the holiday reason. Please try again.');
                          }
                        }}
                        placeholder="e.g. Festival Holiday / Inventory Audit"
                        className="w-full p-2 bg-cardcream rounded-lg border border-hairline text-ink focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-ink-soft mb-1">Normal Delivery Slot Label</label>
                      <input
                        type="text"
                        value={normalWindowInput}
                        onChange={(e) => setDraftNormalWindow(e.target.value)}
                        onBlur={async (e) => {
                          const val = e.target.value.trim() || 'Normal 2:15–5:15 PM';
                          setNormalWindow(val);
                          setDraftNormalWindow(null);
                          const saved = await updateStoreSettings({ normal_window: val });
                          if (!saved) showAdminAlert('error', 'Unable to save delivery window.');
                        }}
                        placeholder="Normal 2:15–5:15 PM"
                        className="w-full p-2 bg-cardcream rounded-lg border border-hairline text-ink focus:outline-none"
                      />
                    </div>

                    <div className="pt-1 space-y-2">
                      <label className="flex items-center justify-between text-ink">
                        <span>Store Open for Orders</span>
                        <input
                          type="checkbox"
                          checked={isStoreOpen}
                          onChange={async (e) => {
                            const nextValue = e.target.checked;
                            const previousValue = isStoreOpen;
                            setIsStoreOpen(nextValue);
                            const saved = await updateStoreSettings({ is_store_open: nextValue });
                            if (!saved) {
                              setIsStoreOpen(previousValue);
                              showAdminAlert('error', 'Unable to update store status. Please try again.');
                            }
                          }}
                          className="accent-forest w-4 h-4"
                        />
                      </label>

                      <label className="flex items-center justify-between text-ink">
                        <span>Delivery Riders Available</span>
                        <input
                          type="checkbox"
                          checked={staffAvailable}
                          onChange={async (e) => {
                            const nextValue = e.target.checked;
                            const previousValue = staffAvailable;
                            setStaffAvailable(nextValue);
                            const saved = await updateStoreSettings({ staff_available: nextValue });
                            if (!saved) {
                              setStaffAvailable(previousValue);
                              showAdminAlert('error', 'Unable to update staff availability. Please try again.');
                            }
                          }}
                          className="accent-forest w-4 h-4"
                        />
                      </label>
                    </div>
                  </div>
                </div>

                {/* Live Delivery Staff List */}
                <div className="p-4 bg-paper border border-hairline rounded-2xl space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-ink font-serif text-sm">
                      Delivery Riders ({riders.length})
                    </h3>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${staffAvailable ? 'bg-forest/10 text-forest' : 'bg-kumkum/10 text-kumkum'}`}>
                      {staffAvailable ? 'Dispatch Active' : 'Riders Offline'}
                    </span>
                  </div>
                  {riders.length === 0 ? (
                    <p className="text-xs text-ink-soft italic p-3 bg-cardcream/50 rounded-xl border border-dashed border-hairline">
                      No staff/rider profiles found yet. Users with Supabase <code className="font-mono">app_metadata.role = &quot;staff&quot;</code> appear here automatically.
                    </p>
                  ) : (
                    <div className="space-y-2 text-xs">
                      {riders.map((rider) => (
                        <div key={rider.id} className="flex justify-between items-center p-2.5 bg-cardcream rounded-xl border border-hairline/60">
                          <div>
                            <span className="font-semibold text-ink block">{rider.name}</span>
                            {rider.phone && <span className="text-[10px] text-ink-soft font-mono">{rider.phone}</span>}
                          </div>
                          <span className={`text-[11px] font-bold capitalize px-2 py-0.5 rounded-full ${
                            rider.status === 'available'
                              ? 'bg-forest/10 text-forest'
                              : rider.status === 'busy'
                              ? 'bg-saffron-base/20 text-ink'
                              : 'bg-hairline/60 text-ink-soft'
                          }`}>
                            {rider.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Delivery Zones & PIN Serviceability Management */}
              <div className="p-4 bg-paper border border-hairline rounded-2xl space-y-4 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-ink font-serif text-sm flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-forest" />
                      <span>Delivery PIN Zones & Serviceability Rules</span>
                    </h3>
                    <p className="text-[11px] text-ink-soft">
                      Configure per-PIN delivery fee, free threshold, 15-min emergency availability, and strict PIN enforcement
                    </p>
                  </div>
                  <label className="flex items-center gap-2 font-bold text-ink cursor-pointer">
                    <span>Strict PIN Allowlist</span>
                    <input
                      type="checkbox"
                      checked={enforceDeliveryZones}
                      onChange={async (e) => {
                        const saved = await updateStoreSettings({ enforce_delivery_zones: e.target.checked });
                        if (!saved) {
                          showAdminAlert('error', 'Unable to update strict PIN zone enforcement.');
                        }
                      }}
                      className="accent-forest w-4 h-4"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {deliveryZones.map((zone) => (
                    <div key={zone.pincode} className="p-3 bg-cardcream rounded-xl border border-hairline flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-ink">{zone.pincode}</span>
                          <span className="text-[10px] font-bold text-forest bg-forest/10 px-1.5 py-0.2 rounded">
                            {zone.estimatedMins}m
                          </span>
                        </div>
                        <p className="font-semibold text-ink">{zone.areaName}</p>
                        <p className="text-[10px] text-ink-soft">
                          Fee: ₹{zone.deliveryFee} • Free ≥ ₹{zone.freeDeliveryMin} •{' '}
                          {zone.emergencyEnabled ? '15m Express ON' : 'Normal Only'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await deleteDeliveryZone(zone.pincode);
                          if (!ok) showAdminAlert('error', `Could not remove PIN ${zone.pincode}.`);
                        }}
                        className="p-1 text-kumkum hover:bg-kumkum/10 rounded-lg cursor-pointer"
                        title="Delete PIN zone"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-hairline/60 grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                  <div>
                    <label className="block text-[10px] font-bold text-ink-soft mb-1">PIN Code *</label>
                    <input
                      type="text"
                      maxLength={6}
                      value={zoneForm.pincode}
                      onChange={(e) => setZoneForm({ ...zoneForm, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                      placeholder="500033"
                      className="w-full p-2 bg-cardcream rounded-lg border border-hairline font-mono text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold text-ink-soft mb-1">Area Name *</label>
                    <input
                      type="text"
                      value={zoneForm.areaName}
                      onChange={(e) => setZoneForm({ ...zoneForm, areaName: e.target.value })}
                      placeholder="e.g. Kondapur"
                      className="w-full p-2 bg-cardcream rounded-lg border border-hairline text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-ink-soft mb-1">Fee (₹) / Free ≥</label>
                    <div className="flex gap-1">
                      <input
                        type="number"
                        value={zoneForm.deliveryFee}
                        onChange={(e) => setZoneForm({ ...zoneForm, deliveryFee: e.target.value })}
                        className="w-1/2 p-2 bg-cardcream rounded-lg border border-hairline font-mono text-xs"
                      />
                      <input
                        type="number"
                        value={zoneForm.freeDeliveryMin}
                        onChange={(e) => setZoneForm({ ...zoneForm, freeDeliveryMin: e.target.value })}
                        className="w-1/2 p-2 bg-cardcream rounded-lg border border-hairline font-mono text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-ink-soft mb-1">Express ETA</label>
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-ink pt-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={zoneForm.emergencyEnabled}
                        onChange={(e) => setZoneForm({ ...zoneForm, emergencyEnabled: e.target.checked })}
                        className="accent-forest"
                      />
                      <span>Emergency</span>
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      if (zoneForm.pincode.length !== 6 || !zoneForm.areaName.trim()) {
                        showAdminAlert('error', 'Enter a 6-digit PIN code and area name.');
                        return;
                      }
                      const ok = await saveDeliveryZone(zoneForm);
                      if (ok) {
                        setZoneForm({
                          pincode: '',
                          areaName: '',
                          deliveryFee: '10',
                          freeDeliveryMin: '199',
                          estimatedMins: '15',
                          emergencyEnabled: true
                        });
                        showAdminAlert('success', 'Delivery zone saved cleanly.');
                      } else {
                        showAdminAlert('error', 'Failed to save delivery zone.');
                      }
                    }}
                    className="px-3 py-2 bg-forest hover:bg-forest-soft text-paper rounded-lg text-xs font-bold cursor-pointer"
                  >
                    + Save PIN
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: STORE ANNOUNCEMENT & BANNER */}
          {activeTab === 'announcement' && (
            <div className="bg-cardcream border border-hairline rounded-crate p-5 shadow-xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif font-bold text-lg text-ink flex items-center gap-2">
                    <Megaphone className="w-5 h-5 text-forest" />
                    <span>Store Announcement & Notice Banner</span>
                  </h2>
                  <p className="text-xs text-ink-soft">
                    Broadcast instant updates, seasonal harvest alerts, or festival delivery announcements directly to your customers.
                  </p>
                </div>
                <button
                  onClick={() => {
                    setStoreAnnouncement((prev) => ({ ...prev, enabled: !prev.enabled }));
                    setAnnouncementSavedToast(true);
                    setTimeout(() => setAnnouncementSavedToast(false), 3000);
                  }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 ${
                    storeAnnouncement?.enabled
                      ? 'bg-forest text-paper border-forest'
                      : 'bg-paper text-ink-soft border-hairline'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${storeAnnouncement?.enabled ? 'bg-paper animate-pulse' : 'bg-kumkum'}`} />
                  <span>Banner: {storeAnnouncement?.enabled ? 'ACTIVE ON SITE' : 'PAUSED'}</span>
                </button>
              </div>

              {announcementSavedToast && (
                <div className="p-3 bg-forest/15 border border-forest/30 text-forest rounded-xl text-xs font-bold flex items-center gap-2 animate-fade-in">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Announcement banner updated and synced to live customer storefront!</span>
                </div>
              )}

              {/* Edit Banner Form */}
              <div className="p-4 bg-paper rounded-2xl border border-hairline space-y-4">
                <div>
                  <label className="block text-xs font-bold text-ink mb-1.5">
                    Live Banner Announcement Message
                  </label>
                  <textarea
                    rows={3}
                    value={announcementText}
                    onChange={(e) => setDraftAnnouncementText(e.target.value)}
                    placeholder="Enter broadcast message for customers..."
                    className="w-full p-3 bg-cardcream/60 rounded-xl border border-hairline text-ink text-xs focus:outline-none focus:border-forest"
                  />
                </div>

                {/* Quick Presets */}
                <div>
                  <label className="block text-[11px] font-bold text-ink-soft uppercase tracking-wider mb-2">
                    Quick Suggestion Presets:
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {[
                      '🌾 Fresh organic harvest Sona Masoori Raw Rice arrived today! Order fresh.',
                      '⚡ 15-Minute Emergency Delivery Active across Jubilee Hills & Banjara Hills.',
                      '🎉 Festival Special: Free Delivery on all grocery orders above ₹199!',
                      '🥥 Cold-Pressed Sesame & Groundnut Oil restocked in fresh 1L bottles.',
                      '🌧️ Monsoon Advisory: Delivery riders equipped with waterproof packaging.'
                    ].map((preset, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setDraftAnnouncementText(preset)}
                        className="px-2.5 py-1 bg-cardcream hover:bg-hairline/60 text-ink border border-hairline/80 rounded-lg text-[11px] text-left transition-colors"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-hairline">
                  <span className="text-[11px] text-ink-soft">
                    Changes immediately reflect on customer homepage upon saving.
                  </span>
                  <button
                    onClick={() => {
                      setStoreAnnouncement({
                        text: announcementText.trim() || 'Welcome to Nissi Super Stores!',
                        enabled: true
                      });
                      setDraftAnnouncementText(null);
                      setAnnouncementSavedToast(true);
                      setTimeout(() => setAnnouncementSavedToast(false), 3000);
                    }}
                    className="px-4 py-2 bg-forest hover:bg-forest/90 text-paper font-bold text-xs rounded-xl shadow-xs transition-all flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Save & Publish to Storefront</span>
                  </button>
                </div>
              </div>

              {/* Storefront Preview of the Banner */}
              <div className="space-y-2">
                <span className="text-xs font-bold text-ink-soft uppercase tracking-wider flex items-center gap-1">
                  <Eye className="w-3.5 h-3.5" /> Customer Storefront Live Preview
                </span>
                <div className="p-3 bg-forest text-paper rounded-2xl text-xs font-medium flex items-center justify-between shadow-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-base">📢</span>
                    <span>{announcementText || 'Store announcement will be displayed here'}</span>
                  </div>
                  <span className="text-[10px] bg-paper/20 px-2 py-0.5 rounded-full font-bold uppercase shrink-0">
                    Live Banner
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: MORNING ESSENTIALS SUBSCRIPTIONS */}
          {activeTab === 'subscriptions' && (
            <div className="bg-cardcream border border-hairline rounded-crate p-5 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif font-bold text-lg text-ink">6:30 AM Morning Essentials Subscriptions</h2>
                  <p className="text-xs text-ink-soft">Recurring morning milk, dairy, and pooja delivery schedules</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold bg-forest/10 text-forest px-3 py-1 rounded-xl">
                    {subscriptions.length} Total
                  </span>
                  <button
                    type="button"
                    disabled={isDispatchingSubs || morningDispatchPlan.dueSubscriptions.length === 0}
                    onClick={async () => {
                      setIsDispatchingSubs(true);
                      try {
                        const res = await dispatchDueMorningSubscriptions(tomorrowIso);
                        showAdminAlert(res?.success ? 'success' : 'error', res?.message || 'Morning dispatch finished.');
                      } finally {
                        setIsDispatchingSubs(false);
                      }
                    }}
                    className="px-3.5 py-1.5 bg-forest hover:bg-forest-soft disabled:opacity-50 text-paper rounded-xl text-xs font-bold cursor-pointer"
                  >
                    {isDispatchingSubs
                      ? 'Dispatching...'
                      : `Dispatch Tomorrow (${morningDispatchPlan.dueSubscriptions.length})`}
                  </button>
                </div>
              </div>

              {morningDispatchPlan.dueSubscriptions.length > 0 && (
                <div className="p-3.5 bg-paper rounded-2xl border border-forest/25 text-xs space-y-1.5">
                  <div className="flex items-center justify-between font-bold text-forest">
                    <span>Morning Route Manifest ({tomorrowIso})</span>
                    <span className="font-mono">Est. ₹{morningDispatchPlan.totalValue}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(morningDispatchPlan.totalsByUnit).map(([label, qty]) => (
                      <span key={label} className="px-2.5 py-0.5 bg-forest/10 text-ink rounded-full text-[11px] font-semibold">
                        {qty}x {label}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {subscriptions.length === 0 ? (
                <div className="p-8 bg-paper rounded-2xl border border-dashed border-hairline text-center text-xs text-ink-soft">
                  No morning subscriptions recorded yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {subscriptions.map((sub) => (
                    <div key={sub.id} className="p-4 bg-paper rounded-2xl border border-hairline space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-serif font-bold text-sm text-ink">{sub.productName}</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          sub.status === 'Active' ? 'bg-forest/10 text-forest' : 'bg-saffron-base/20 text-ink'
                        }`}>
                          {sub.status}
                        </span>
                      </div>
                      <p className="text-ink-soft">
                        {sub.quantity}x {sub.unit} • {sub.frequency} ({sub.deliveryTime})
                      </p>
                      <p className="text-[11px] text-ink-soft/80">
                        {sub.customerName || 'Customer'} • {sub.address}
                      </p>
                      <p className="text-[10px] font-mono font-bold text-forest">
                        Next: {sub.nextDelivery}
                      </p>
                      <div className="flex items-center gap-2 pt-2 border-t border-hairline/60">
                        <button
                          onClick={async () => {
                            const ok = await toggleSubscriptionStatus(sub.id);
                            if (!ok) {
                              showAdminAlert('error', 'Unable to update subscription status in database.');
                            }
                          }}
                          className="px-2.5 py-1 bg-cardcream hover:bg-hairline/60 text-ink rounded-lg text-[10px] font-bold border border-hairline flex items-center gap-1 cursor-pointer"
                        >
                          {sub.status === 'Active' ? (
                            <>
                              <Pause className="w-3 h-3 text-saffron-base" /> Pause
                            </>
                          ) : (
                            <>
                              <Play className="w-3 h-3 text-forest" /> Resume
                            </>
                          )}
                        </button>
                        <button
                          onClick={async () => {
                            const ok = await cancelSubscription(sub.id);
                            if (!ok) {
                              showAdminAlert('error', 'Unable to cancel subscription in database.');
                            }
                          }}
                          className="px-2.5 py-1 bg-kumkum/10 hover:bg-kumkum/20 text-kumkum rounded-lg text-[10px] font-bold border border-kumkum/20 flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" /> Cancel
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 7: UTILITY BILLS & RECHARGES DESK */}
          {activeTab === 'utilities' && (
            <div className="bg-cardcream border border-hairline rounded-crate p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-serif font-bold text-lg text-ink">Utility Bills & Recharges Desk</h2>
                  <p className="text-xs text-ink-soft">
                    Manage customer mobile recharges, electricity bills, and DTH payment requests
                  </p>
                </div>
                <span className="text-xs font-bold bg-forest/10 text-forest px-3 py-1 rounded-xl">
                  {(utilityTransactions || []).length} Total
                </span>
              </div>

              {(utilityTransactions || []).length === 0 ? (
                <div className="p-8 bg-paper rounded-2xl border border-dashed border-hairline text-center text-xs text-ink-soft">
                  No utility payment requests recorded yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {utilityTransactions.map((txn) => (
                    <div
                      key={txn.id}
                      className="p-4 bg-paper rounded-2xl border border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-ink">#{txn.referenceId || txn.id}</span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-forest/10 text-forest">
                            {txn.categoryName || txn.serviceType}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              txn.status === 'Completed'
                                ? 'bg-forest/15 text-forest'
                                : txn.status === 'Failed'
                                ? 'bg-kumkum/15 text-kumkum'
                                : 'bg-saffron-base/25 text-ink'
                            }`}
                          >
                            {txn.status}
                          </span>
                        </div>
                        <p className="text-ink font-medium">
                          Account / Number: <span className="font-mono font-bold">{txn.accountNumber}</span>
                          {txn.provider ? ` • ${txn.provider}` : ''}
                        </p>
                        <p className="text-[11px] text-ink-soft">
                          {txn.customerName || 'Customer'} • {txn.customerPhone || 'N/A'} •{' '}
                          {txn.createdAt
                            ? new Date(txn.createdAt).toLocaleString('en-IN', {
                                dateStyle: 'short',
                                timeStyle: 'short'
                              })
                            : 'Today'}
                        </p>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <span className="font-mono font-bold text-base text-forest">₹{txn.amount}</span>
                        {txn.status !== 'Completed' && (
                          <button
                            onClick={async () => {
                              setUpdatingUtilityId(txn.id);
                              try {
                                const ok = await updateUtilityTransactionStatus(txn.id, 'Completed');
                                if (!ok) {
                                  showAdminAlert('error', 'Failed to mark utility request completed.');
                                }
                              } finally {
                                setUpdatingUtilityId(null);
                              }
                            }}
                            disabled={updatingUtilityId === txn.id}
                            className="px-3 py-1.5 bg-forest hover:bg-forest-soft text-paper rounded-xl text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {updatingUtilityId === txn.id ? 'Updating...' : 'Mark Completed'}
                          </button>
                        )}
                        {txn.status !== 'Failed' && (
                          <button
                            onClick={async () => {
                              setUpdatingUtilityId(txn.id);
                              try {
                                const ok = await updateUtilityTransactionStatus(txn.id, 'Failed');
                                if (!ok) {
                                  showAdminAlert('error', 'Failed to mark utility request as failed.');
                                }
                              } finally {
                                setUpdatingUtilityId(null);
                              }
                            }}
                            disabled={updatingUtilityId === txn.id}
                            className="px-3 py-1.5 bg-kumkum/10 hover:bg-kumkum/20 text-kumkum border border-kumkum/30 rounded-xl text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                          >
                            Mark Failed
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 8: RIDER CASH & UPI SETTLEMENTS */}
          {activeTab === 'settlements' && (
            <div className="bg-cardcream border border-hairline rounded-crate p-5 shadow-xs space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-serif font-bold text-lg text-ink">End-of-Shift Cash & UPI Reconciliation</h2>
                  <p className="text-xs text-ink-soft">
                    Reconcile delivered COD cash and doorstep UPI collections per rider into closed settlement batches
                  </p>
                </div>
                <span className="text-xs font-bold bg-forest/10 text-forest px-3 py-1 rounded-xl">
                  {unsettledCollections.length} Pending Riders
                </span>
              </div>

              {unsettledCollections.length === 0 ? (
                <div className="p-6 bg-paper rounded-2xl border border-dashed border-hairline text-center text-xs text-ink-soft">
                  All delivered & paid orders have been reconciled cleanly.
                </div>
              ) : (
                <div className="space-y-3">
                  {unsettledCollections.map((grp) => (
                    <div
                      key={grp.riderKey}
                      className="p-4 bg-paper rounded-2xl border border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-serif font-bold text-sm text-ink">{grp.riderName}</span>
                          <span className="px-2 py-0.5 rounded-full bg-forest/10 text-forest text-[10px] font-bold">
                            {grp.orderIds.length} Order(s)
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-3 text-[11px] font-mono">
                          <span className="text-kumkum font-bold">Cash (COD): ₹{grp.cashAmount}</span>
                          <span className="text-forest font-bold">Doorstep UPI: ₹{grp.upiAmount}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={settlingKey === grp.riderKey}
                        onClick={async () => {
                          setSettlingKey(grp.riderKey);
                          try {
                            const ok = await settleRiderCollection(grp, 'End of shift cash reconciliation');
                            showAdminAlert(
                              ok ? 'success' : 'error',
                              ok
                                ? `Settled ₹${grp.totalAmount} from ${grp.riderName}.`
                                : 'Could not record rider settlement batch.'
                            );
                          } finally {
                            setSettlingKey(null);
                          }
                        }}
                        className="px-4 py-2 bg-forest hover:bg-forest-soft disabled:opacity-50 text-paper rounded-xl text-xs font-bold cursor-pointer shrink-0"
                      >
                        {settlingKey === grp.riderKey ? 'Settling...' : `Settle ₹${grp.totalAmount}`}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {(riderSettlements || []).length > 0 && (
                <div className="pt-3 border-t border-hairline space-y-2">
                  <h3 className="font-serif font-bold text-sm text-ink">Recent Settlement History</h3>
                  <div className="space-y-2">
                    {riderSettlements.map((batch) => (
                      <div key={batch.id} className="p-3 bg-paper rounded-xl border border-hairline flex items-center justify-between text-xs">
                        <div>
                          <span className="font-mono font-bold text-forest">#{batch.id}</span>
                          <span className="font-semibold text-ink ml-2">{batch.riderName}</span>
                          <span className="text-[11px] text-ink-soft ml-2">({batch.orderIds?.length || 0} orders)</span>
                        </div>
                        <div className="font-mono font-bold text-ink">
                          Cash ₹{batch.cashAmount} • UPI ₹{batch.upiAmount}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

        </div>
      </div>

      {/* ADD NEW PRODUCT MODAL */}
      {isAddProductOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60 backdrop-blur-xs animate-fade-in overflow-y-auto">
          <div className="relative w-full max-w-3xl bg-cardcream border border-hairline rounded-3xl shadow-2xl overflow-hidden my-8 max-h-[90vh] flex flex-col">

            {/* Modal Header */}
            <div className="px-6 py-4 bg-paper border-b border-hairline flex items-center justify-between sticky top-0 z-10">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-forest/10 text-forest rounded-xl">
                  {editingProduct ? <Pencil className="w-5 h-5" /> : <Plus className="w-5 h-5 stroke-[2.5]" />}
                </div>
                <div>
                  <h2 className="font-serif font-bold text-lg text-ink">
                    {editingProduct ? `Edit Product: ${editingProduct.name}` : 'Add New Product to Storefront'}
                  </h2>
                  <p className="text-xs text-ink-soft">Instantly visible in search, categories, and customer cart</p>
                </div>
              </div>
              <button
                onClick={() => {
                  setIsAddProductOpen(false);
                  setEditingProduct(null);
                  setFormError('');
                }}
                className="p-2 hover:bg-cardcream rounded-xl text-ink-soft hover:text-ink transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body: Form & Live Preview */}
            <div className="p-6 overflow-y-auto flex-1 space-y-6">

              {formError && (
                <div className="p-3 bg-kumkum/10 border border-kumkum/30 text-kumkum rounded-xl text-xs font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

                {/* Form Fields Column */}
                <form id="add-product-form" onSubmit={handleCreateProduct} className="lg:col-span-7 space-y-4 text-xs">

                  {/* Product Names (English & Telugu) */}
                  <div className="space-y-3 p-4 bg-paper rounded-2xl border border-hairline">
                    <h3 className="font-bold text-ink uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5 text-forest" />
                      <span>Product Information</span>
                    </h3>

                    <div>
                      <label className="block font-bold text-ink mb-1">
                        Product Name (English) <span className="text-kumkum">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Sona Masoori Raw Rice"
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        className="w-full p-2.5 bg-cardcream/60 rounded-xl border border-hairline text-ink focus:outline-none focus:border-forest"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-ink-soft mb-1">
                        Telugu Name (తెలుగు పేరు - Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. సోనా మసూరి బియ్యం"
                        value={formData.nameTe}
                        onChange={(e) => setFormData({ ...formData, nameTe: e.target.value })}
                        className="w-full p-2.5 bg-cardcream/60 rounded-xl border border-hairline text-ink focus:outline-none focus:border-forest"
                      />
                    </div>

                    {/* Category & Unit */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block font-bold text-ink mb-1">Category</label>
                        <select
                          value={formData.category}
                          onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                          className="w-full p-2.5 bg-cardcream/60 rounded-xl border border-hairline text-ink focus:outline-none focus:border-forest font-medium"
                        >
                          {CATEGORIES.filter((c) => c.id !== 'all' && c.id !== 'utilities').map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.icon} {cat.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-bold text-ink mb-1">Pack Size / Unit</label>
                        <input
                          type="text"
                          placeholder="e.g. 1 kg, 500 ml, 1 Pack"
                          value={formData.unit}
                          onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                          className="w-full p-2.5 bg-cardcream/60 rounded-xl border border-hairline text-ink focus:outline-none focus:border-forest"
                        />
                      </div>
                    </div>

                    {/* Quick Unit Chips */}
                    <div>
                      <span className="text-[10px] text-ink-soft/80 font-medium">Quick Select Unit:</span>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {QUICK_UNITS.map((u) => (
                          <button
                            key={u}
                            type="button"
                            onClick={() => setFormData({ ...formData, unit: u })}
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border transition-all ${
                              formData.unit === u
                                ? 'bg-forest text-paper border-forest'
                                : 'bg-paper text-ink-soft hover:text-ink border-hairline hover:bg-cardcream'
                            }`}
                          >
                            {u}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Pricing & Stock Card */}
                  <div className="space-y-3 p-4 bg-paper rounded-2xl border border-hairline">
                    <h3 className="font-bold text-ink uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                      <TrendingUp className="w-3.5 h-3.5 text-forest" />
                      <span>Pricing & Inventory</span>
                    </h3>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-ink mb-1">
                          Selling Price (₹) <span className="text-kumkum">*</span>
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="1"
                          required
                          placeholder="e.g. 120"
                          value={formData.price}
                          onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                          className="w-full p-2.5 bg-cardcream/60 rounded-xl border border-hairline text-ink font-mono font-bold focus:outline-none focus:border-forest"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-ink mb-1">MRP (₹)</label>
                        <input
                          type="number"
                          step="0.01"
                          min="1"
                          placeholder="e.g. 140"
                          value={formData.mrp}
                          onChange={(e) => setFormData({ ...formData, mrp: e.target.value })}
                          className="w-full p-2.5 bg-cardcream/60 rounded-xl border border-hairline text-ink font-mono focus:outline-none focus:border-forest"
                        />
                      </div>
                    </div>

                    {/* Live Margin / Discount Feedback */}
                    {parseFloat(formData.mrp) > parseFloat(formData.price) && (
                      <div className="p-2 bg-forest/10 border border-forest/20 rounded-xl text-[11px] text-forest font-semibold flex items-center justify-between">
                        <span>Customer Discount:</span>
                        <span>
                          Save ₹{Math.round(parseFloat(formData.mrp) - parseFloat(formData.price))} ({Math.round(((formData.mrp - formData.price) / formData.mrp) * 100)}% OFF)
                        </span>
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-2.5 pt-1">
                      <div>
                        <label className="block font-bold text-ink mb-1">Cost Price (₹)</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="e.g. 95"
                          value={formData.costPrice}
                          onChange={(e) => setFormData({ ...formData, costPrice: e.target.value })}
                          className="w-full p-2 bg-cardcream/60 rounded-xl border border-hairline text-ink font-mono focus:outline-none focus:border-forest"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-ink mb-1">GST Rate</label>
                        <select
                          value={formData.gstRate}
                          onChange={(e) => setFormData({ ...formData, gstRate: e.target.value })}
                          className="w-full p-2 bg-cardcream/60 rounded-xl border border-hairline text-ink font-mono focus:outline-none focus:border-forest"
                        >
                          <option value="0">0% (Exempt)</option>
                          <option value="5">5% GST</option>
                          <option value="12">12% GST</option>
                          <option value="18">18% GST</option>
                        </select>
                      </div>
                      <div>
                        <label className="block font-bold text-ink mb-1">HSN Code</label>
                        <input
                          type="text"
                          placeholder="e.g. 1006"
                          value={formData.hsnCode}
                          onChange={(e) => setFormData({ ...formData, hsnCode: e.target.value })}
                          className="w-full p-2 bg-cardcream/60 rounded-xl border border-hairline text-ink font-mono focus:outline-none focus:border-forest"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block font-bold text-ink mb-1">Initial Stock (Units)</label>
                        <input
                          type="number"
                          min="0"
                          value={formData.stock}
                          onChange={(e) => setFormData({ ...formData, stock: e.target.value })}
                          className="w-full p-2.5 bg-cardcream/60 rounded-xl border border-hairline text-ink font-mono focus:outline-none focus:border-forest"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-ink mb-1">Low Stock Alert Level</label>
                        <input
                          type="number"
                          min="1"
                          value={formData.lowStockThreshold}
                          onChange={(e) => setFormData({ ...formData, lowStockThreshold: e.target.value })}
                          className="w-full p-2.5 bg-cardcream/60 rounded-xl border border-hairline text-ink font-mono focus:outline-none focus:border-forest"
                        />
                      </div>
                    </div>

                    {/* Additional Pack-Size Variants */}
                    <div className="pt-2 border-t border-hairline/60 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-ink text-[11px]">Extra Pack Sizes / Variants (Optional)</span>
                        <button
                          type="button"
                          onClick={() =>
                            setFormData((prev) => ({
                              ...prev,
                              variants: [...(prev.variants || []), { unit: '', price: '', mrp: '', stock: '10' }]
                            }))
                          }
                          className="px-2 py-1 bg-forest/10 hover:bg-forest/20 text-forest rounded-lg text-[10px] font-bold flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" /> Add Pack Size
                        </button>
                      </div>
                      {(formData.variants || []).map((v, vIdx) => (
                        <div key={vIdx} className="grid grid-cols-12 gap-1.5 items-center bg-cardcream/50 p-2 rounded-xl border border-hairline">
                          <input
                            type="text"
                            placeholder="Unit (e.g. 5 kg)"
                            value={v.unit}
                            onChange={(e) =>
                              setFormData((prev) => ({
                                ...prev,
                                variants: prev.variants.map((item, i) => (i === vIdx ? { ...item, unit: e.target.value } : item))
                              }))
                            }
                            className="col-span-4 p-1.5 bg-paper rounded-lg border border-hairline text-[11px]"
                          />
                          <input
                            type="number"
                            placeholder="Price ₹"
                            value={v.price}
                            onChange={(e) =>
                              setFormData((prev) => ({
                                ...prev,
                                variants: prev.variants.map((item, i) => (i === vIdx ? { ...item, price: e.target.value } : item))
                              }))
                            }
                            className="col-span-3 p-1.5 bg-paper rounded-lg border border-hairline text-[11px] font-mono"
                          />
                          <input
                            type="number"
                            placeholder="MRP ₹"
                            value={v.mrp}
                            onChange={(e) =>
                              setFormData((prev) => ({
                                ...prev,
                                variants: prev.variants.map((item, i) => (i === vIdx ? { ...item, mrp: e.target.value } : item))
                              }))
                            }
                            className="col-span-2 p-1.5 bg-paper rounded-lg border border-hairline text-[11px] font-mono"
                          />
                          <input
                            type="number"
                            placeholder="Stock"
                            value={v.stock}
                            onChange={(e) =>
                              setFormData((prev) => ({
                                ...prev,
                                variants: prev.variants.map((item, i) => (i === vIdx ? { ...item, stock: e.target.value } : item))
                              }))
                            }
                            className="col-span-2 p-1.5 bg-paper rounded-lg border border-hairline text-[11px] font-mono"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setFormData((prev) => ({
                                ...prev,
                                variants: prev.variants.filter((_, i) => i !== vIdx)
                              }))
                            }
                            className="col-span-1 p-1 text-kumkum hover:bg-kumkum/10 rounded-lg flex justify-center"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Product Photo Upload Section */}
                  <div className="space-y-3 p-4 bg-paper rounded-2xl border border-hairline">
                    <div className="flex items-center justify-between">
                      <h3 className="font-bold text-ink uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5 text-forest" />
                        <span>Product Photo</span>
                      </h3>

                      {/* Upload Mode Toggle */}
                      <div className="flex items-center gap-1 bg-cardcream p-1 rounded-xl border border-hairline text-[11px]">
                        <button
                          type="button"
                          onClick={() => setImageInputTab('upload')}
                          className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${
                            imageInputTab === 'upload' ? 'bg-forest text-paper shadow-xs' : 'text-ink-soft hover:text-ink'
                          }`}
                        >
                          Upload File
                        </button>
                        <button
                          type="button"
                          onClick={() => setImageInputTab('url')}
                          className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${
                            imageInputTab === 'url' ? 'bg-forest text-paper shadow-xs' : 'text-ink-soft hover:text-ink'
                          }`}
                        >
                          Web URL
                        </button>
                      </div>
                    </div>

                    {imageInputTab === 'upload' ? (
                      <div>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/*"
                          onChange={handleImageUpload}
                          className="hidden"
                        />
                        <div
                          onClick={() => fileInputRef.current?.click()}
                          className="border-2 border-dashed border-hairline hover:border-forest rounded-2xl p-4 text-center cursor-pointer bg-cardcream/40 hover:bg-cardcream/80 transition-all flex flex-col items-center justify-center gap-2"
                        >
                          <div className="w-10 h-10 rounded-full bg-forest/10 text-forest flex items-center justify-center">
                            <Upload className="w-5 h-5" />
                          </div>
                          <div>
                            <p className="text-xs font-bold text-ink">Click to upload photo from device / camera</p>
                            <p className="text-[10px] text-ink-soft">Supports PNG, JPG, JPEG, WEBP (Max 5 MB)</p>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <input
                          type="url"
                          placeholder="https://images.unsplash.com/..."
                          value={formData.image2D}
                          onChange={(e) => setFormData({ ...formData, image2D: e.target.value })}
                          className="flex-1 p-2.5 bg-cardcream/60 rounded-xl border border-hairline text-ink focus:outline-none focus:border-forest text-[11px]"
                        />
                      </div>
                    )}

                    {formData.image2D && (
                      <div className="flex items-center justify-between text-xs pt-1">
                        <span className="text-forest font-semibold flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Photo attached
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setFormData({ ...formData, image2D: '' });
                            if (fileInputRef.current) fileInputRef.current.value = '';
                          }}
                          className="text-kumkum hover:underline font-semibold text-[11px]"
                        >
                          Remove Photo
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Badge & Description */}
                  <div className="space-y-3 p-4 bg-paper rounded-2xl border border-hairline">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-ink mb-1">Badge Tag</label>
                        <select
                          value={formData.badge}
                          onChange={(e) => setFormData({ ...formData, badge: e.target.value })}
                          className="w-full p-2.5 bg-cardcream/60 rounded-xl border border-hairline text-ink focus:outline-none focus:border-forest font-medium"
                        >
                          <option value="">None</option>
                          <option value="New Arrival">New Arrival</option>
                          <option value="Best Seller">Best Seller</option>
                          <option value="Popular">Popular</option>
                          <option value="Fresh Batch">Fresh Batch</option>
                          <option value="Special Offer">Special Offer</option>
                          <option value="Organic">Organic</option>
                          <option value="Direct from Mill">Direct from Mill</option>
                        </select>
                      </div>

                      <div>
                        <label className="block font-bold text-ink mb-1">Short Description (Optional)</label>
                        <input
                          type="text"
                          placeholder="e.g. Fresh farm sourced, premium quality"
                          value={formData.description}
                          onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                          className="w-full p-2.5 bg-cardcream/60 rounded-xl border border-hairline text-ink focus:outline-none focus:border-forest"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block font-bold text-ink mb-1">Fallback Icon (when no photo)</label>
                      <div className="flex flex-wrap gap-1.5">
                        {['🌾', '🍚', '🥛', '🥬', '🌶️', '🍪', '🥤', '🪔', '🧴', '🧼', '🍫', '🫙'].map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => setFormData({ ...formData, fallbackEmoji: em })}
                            className={`w-8 h-8 rounded-lg border text-base flex items-center justify-center transition-all cursor-pointer ${
                              formData.fallbackEmoji === em
                                ? 'bg-forest/15 border-forest scale-105'
                                : 'bg-cardcream/60 border-hairline hover:border-forest/40'
                            }`}
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                </form>

                {/* Right Column: Live Card Preview */}
                <div className="lg:col-span-5 flex flex-col justify-start space-y-3 sticky top-4">
                  <div className="text-center">
                    <span className="text-xs font-bold text-ink-soft uppercase tracking-wider flex items-center justify-center gap-1">
                      <Eye className="w-3.5 h-3.5" /> Customer Storefront Preview
                    </span>
                    <p className="text-[11px] text-ink-soft/70">Updates in real time as you fill the form</p>
                  </div>

                  {/* Live Product Card Mockup */}
                  <div className="bg-paper border border-hairline rounded-3xl p-4 shadow-sm space-y-3 max-w-sm mx-auto w-full">
                    {/* Image Area */}
                    <div className="w-full h-44 rounded-2xl bg-cardcream/80 flex items-center justify-center relative overflow-hidden border border-hairline/60">
                      {formData.image2D ? (
                        <img
                          src={formData.image2D}
                          alt={formData.name || 'Preview'}
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            e.target.style.display = 'none';
                          }}
                        />
                      ) : (
                        <div className="text-center space-y-1">
                          <span className="text-5xl">
                            {formData.fallbackEmoji || CATEGORIES.find((c) => c.id === formData.category)?.icon || '🛒'}
                          </span>
                          <p className="text-[10px] text-ink-soft">No photo (Fallback icon used)</p>
                        </div>
                      )}

                      {/* Badge Tag */}
                      {formData.badge && (
                        <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 bg-forest text-paper text-[10px] font-bold rounded-full shadow-xs">
                          {formData.badge}
                        </span>
                      )}

                      {/* Discount Tag */}
                      {parseFloat(formData.mrp) > parseFloat(formData.price) && (
                        <span className="absolute top-2.5 right-2.5 px-2.5 py-0.5 bg-saffron-base text-ink text-[10px] font-bold rounded-full shadow-xs">
                          {Math.round(((formData.mrp - formData.price) / formData.mrp) * 100)}% OFF
                        </span>
                      )}
                    </div>

                    {/* Card Body */}
                    <div className="space-y-1">
                      <span className="text-[10px] font-bold text-forest uppercase tracking-wider">
                        {CATEGORIES.find((c) => c.id === formData.category)?.name || formData.category}
                      </span>
                      <h3 className="font-serif font-bold text-sm text-ink line-clamp-1">
                        {formData.name || 'Product Title'}
                      </h3>
                      {formData.nameTe && (
                        <p className="text-[11px] text-ink-soft/80 line-clamp-1">{formData.nameTe}</p>
                      )}
                      <p className="text-[10px] text-ink-soft">{formData.unit || '1 Unit'}</p>
                    </div>

                    {/* Price & Action Row */}
                    <div className="pt-2 border-t border-hairline flex items-center justify-between">
                      <div>
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-mono font-bold text-base text-ink">
                            ₹{formData.price || '0'}
                          </span>
                          {parseFloat(formData.mrp) > parseFloat(formData.price) && (
                            <span className="font-mono text-xs text-ink-soft line-through">
                              ₹{formData.mrp}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-forest font-semibold">
                          Stock: {formData.stock || 0} units
                        </span>
                      </div>

                      <button
                        type="button"
                        className="px-3.5 py-1.5 bg-saffron-gradient text-ink font-bold text-xs rounded-xl shadow-xs"
                      >
                        + Add
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 bg-paper border-t border-hairline flex items-center justify-end gap-3 sticky bottom-0">
              <button
                type="button"
                onClick={() => {
                  setIsAddProductOpen(false);
                  setEditingProduct(null);
                  setFormError('');
                }}
                className="px-4 py-2 bg-cardcream hover:bg-hairline/60 text-ink rounded-xl text-xs font-semibold transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="add-product-form"
                disabled={isSubmittingProduct}
                className="px-5 py-2 bg-forest hover:bg-forest/90 disabled:opacity-60 text-paper rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
              >
                {editingProduct ? <Pencil className="w-4 h-4" /> : <Plus className="w-4 h-4 stroke-[2.5]" />}
                <span>
                  {isSubmittingProduct
                    ? 'Saving...'
                    : editingProduct
                    ? 'Save Product Changes'
                    : 'Add Product to Live Store'}
                </span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* PRINT THERMAL PACKING SLIP MODAL */}
      {printOrder && (
        <div className="print-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60 backdrop-blur-xs animate-fade-in">
          <div className="print-receipt-area bg-white text-black border border-hairline rounded-2xl p-6 max-w-md w-full font-mono text-xs space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            {/* Thermal Receipt Header */}
            <div className="text-center space-y-1 pb-3 border-b border-dashed border-gray-400">
              <img
                src="/logo.jpeg"
                alt="Nissi Logo"
                className="w-12 h-12 rounded-full mx-auto mb-1.5 object-cover ring-1 ring-gray-300"
              />
              <h2 className="font-bold text-base tracking-wider uppercase">NISSI SUPER STORES</h2>
              <p className="text-[10px] text-gray-600">Kirana at Delivery Speed • Hyderabad</p>
              <p className="text-[9px] text-gray-500">Order Dispatch Packing Slip</p>
              <p className="text-[10px] font-bold mt-1">ORDER #{printOrder.id} ({printOrder.deliveryType})</p>
            </div>

            {/* Customer Details */}
            <div className="text-[11px] space-y-0.5 pb-2 border-b border-dashed border-gray-400">
              <p><strong>Customer:</strong> {printOrder.customerName}</p>
              <p><strong>Phone:</strong> {printOrder.phone}</p>
              <p><strong>Address:</strong> {printOrder.address}</p>
              <p><strong>Time:</strong> {printOrder.placedAt}</p>
              <p className="text-forest font-bold"><strong>HANDOVER:</strong> Direct Delivery</p>
            </div>

            {/* Itemized Table */}
            <div className="space-y-1 py-1 border-b border-dashed border-gray-400 text-[11px]">
              <div className="flex justify-between font-bold pb-1">
                <span>ITEM</span>
                <span>QTY x RATE = AMT</span>
              </div>
              {(printOrder.items || []).map((it, idx) => (
                <div key={idx} className="flex justify-between">
                  <span className="truncate max-w-[200px]">{resolveItemName(it)}{it.unit ? ` (${it.unit})` : ''}</span>
                  <span>{it.quantity || 1} x ₹{it.price || 0} = ₹{(it.quantity || 1) * (it.price || 0)}</span>
                </div>
              ))}
            </div>

            {/* Total Calculations */}
            <div className="space-y-1 text-[11px] pb-2 border-b border-dashed border-gray-400">
              <div className="flex justify-between">
                <span>Subtotal:</span>
                <span>₹{printOrder.subtotal}</span>
              </div>
              {printOrder.discountAmount > 0 && (
                <div className="flex justify-between text-green-700">
                  <span>Coupon ({printOrder.appliedCoupon}):</span>
                  <span>-₹{printOrder.discountAmount}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Delivery Fee:</span>
                <span>₹{printOrder.deliveryFee}</span>
              </div>
              {Number(printOrder.emergencyFee || 0) > 0 && (
                <div className="flex justify-between text-red-700 font-semibold">
                  <span>Emergency Express Fee:</span>
                  <span>+₹{printOrder.emergencyFee}</span>
                </div>
              )}
              {(() => {
                const gst = computeGstBreakdown(printOrder.items || [], products);
                return (
                  <div className="text-[10px] text-gray-700 pt-1 mt-1 border-t border-dotted border-gray-300 space-y-0.5">
                    <div className="flex justify-between">
                      <span>Taxable Value:</span>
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
                <span>₹{printOrder.totalAmount}</span>
              </div>
              <p className="text-[10px] text-gray-600">Payment: {printOrder.paymentMethod || 'COD'}</p>
            </div>

            {/* Simulated Barcode */}
            <div className="text-center pt-2 space-y-1">
              <div className="flex justify-center items-end h-8 gap-0.5">
                {[4, 2, 6, 3, 8, 2, 5, 2, 7, 3, 5, 2, 8, 3, 6, 2, 4, 3, 7, 2, 5, 4, 6].map((h, i) => (
                  <div key={i} className="bg-black w-1" style={{ height: `${h * 4}px` }} />
                ))}
              </div>
              <span className="text-[9px] text-gray-500 tracking-widest font-mono">*{printOrder.id}*</span>
              <p className="text-[9px] text-gray-500">Thank you for shopping at Nissi Super Stores!</p>
            </div>

            {/* Action Buttons */}
            <div className="flex justify-end gap-2 pt-3 border-t border-gray-300 print:hidden font-sans">
              <button
                onClick={() => setPrintOrder(null)}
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

    </div>
  );
}
