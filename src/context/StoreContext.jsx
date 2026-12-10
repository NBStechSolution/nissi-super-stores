import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { INITIAL_PRODUCTS, TELUGU_TRANSLATIONS, getProductVariants } from '../data/mockData';
import { PAYMENT_CONFIG } from '../data/paymentConfig';
import {
  fetchProductsFromSupabase,
  fetchProductVariantsFromSupabase,
  createSecureOrderInSupabase,
  cancelCustomerOrderInSupabase,
  saveProductToSupabase,
  deleteProductFromSupabase,
  fetchOrdersFromSupabase,
  fetchCustomerOrdersFromSupabase,
  updateOrderStatusInSupabase,
  updateOrderPaymentInSupabase,
  fetchStoreSettingsFromSupabase,
  updateStoreSettingsInSupabase,
  subscribeToStoreSettings,
  fetchRidersFromSupabase,
  assignOrderToRiderInSupabase,
  updateRiderStatusInSupabase,
  createSubscriptionInSupabase,
  fetchSubscriptionsFromSupabase,
  updateSubscriptionStatusInSupabase,
  updateSubscriptionStatusByAdminInSupabase,
  deleteSubscriptionInSupabase,
  deleteSubscriptionByAdminInSupabase,
  createUtilityTransactionInSupabase,
  fetchUtilityTransactionsFromSupabase,
  updateUtilityTransactionStatusInSupabase,
  subscribeToOrders,
  subscribeToProducts,
  subscribeToProductVariants,
  mapOrderRow
} from '../lib/supabaseSync';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import {
  getCurrentAuthSession,
  subscribeToAuthChanges,
  signOutAuth
} from '../lib/supabaseAuth';
import {
  MIN_ORDER_FREE_DELIVERY,
  PROMO_COUPONS,
  isManagementRole,
  isStaffRole,
  normalizePhoneDigits,
  validateAndComputeCoupon,
  calculateCartTotals,
  mergeCartItem,
  computeNextDeliveryLabel,
  restoreOrderStockInProducts
} from '../utils/storeHelpers';

const StoreContext = createContext();

const readLocalJson = (key, fallback) => {
  try {
    const saved = localStorage.getItem(key);
    if (saved) return JSON.parse(saved);
  } catch (e) {
    console.warn(`Could not parse ${key} from localStorage:`, e);
  }
  return fallback;
};

const writeLocalJson = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn(`Could not persist ${key} to localStorage:`, e);
  }
};

const getOrCreateClientToken = () => {
  try {
    const existing = localStorage.getItem('nissi_client_token_v1');
    if (existing) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `tok-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem('nissi_client_token_v1', generated);
    return generated;
  } catch {
    return `tok-${Date.now()}`;
  }
};

const createDoorstepReference = () => `DOORSTEP-${Date.now().toString().slice(-6)}`;

const UTILITY_SERVICE_CARDS = INITIAL_PRODUCTS.filter((p) => p.isUtility);

const mergeProductsWithVariants = (remoteProducts, remoteVariants, prevProducts = []) => {
  const utilityIds = new Set(UTILITY_SERVICE_CARDS.map((u) => u.id));
  const cleanRemote = remoteProducts.filter((p) => p && !utilityIds.has(p.id) && !p.isUtility);
  const remoteIds = new Set(cleanRemote.map((p) => p.id));
  const localOnly = prevProducts.filter((p) => p && !p.isUtility && !utilityIds.has(p.id) && !remoteIds.has(p.id));

  const variantsByProduct = new Map();
  if (Array.isArray(remoteVariants)) {
    remoteVariants.forEach((variant) => {
      const existing = variantsByProduct.get(variant.productId) || [];
      existing.push({
        unit: variant.unit,
        price: variant.price,
        mrp: variant.mrp,
        stock: variant.stock,
        lowStockThreshold: variant.lowStockThreshold,
        variantId: variant.variantId || variant.id
      });
      variantsByProduct.set(variant.productId, existing);
    });
  }

  const mappedRemote = cleanRemote.map((product) => {
    const variants = variantsByProduct.get(product.id);
    return variants && variants.length > 0 ? { ...product, variants } : product;
  });

  return { merged: [...mappedRemote, ...localOnly, ...UTILITY_SERVICE_CARDS], localOnly };
};

export const StoreProvider = ({ children }) => {
  const [language, setLanguage] = useState('en');
  const [clientToken] = useState(() => getOrCreateClientToken());

  const [session] = useState(() => readLocalJson('nissi_user_session', null));
  const [isLoggedIn, setIsLoggedIn] = useState(Boolean(session));
  const [userPhone, setUserPhone] = useState(session?.phone || '');
  const [userName, setUserName] = useState(session?.name || '');
  const [isLoginOpen, setIsLoginOpen] = useState(false);
  const [loginPromptMessage, setLoginPromptMessage] = useState('');
  const [pendingCartAction, setPendingCartAction] = useState(null);
  const pendingCartActionRef = useRef(null);
  const fulfillPendingCartActionRef = useRef(null);
  const [supabaseAuthUser, setSupabaseAuthUser] = useState(null);
  const [supabaseAuthRole, setSupabaseAuthRole] = useState(null);

  const [isStoreOpen, setIsStoreOpen] = useState(true);
  const [isHolidayClosed, setIsHolidayClosed] = useState(false);
  const [holidayReason, setHolidayReason] = useState('');
  const [emergencyAvailable, setEmergencyAvailable] = useState(true);
  const [staffAvailable, setStaffAvailable] = useState(true);
  const [normalWindow, setNormalWindow] = useState('Normal 2:15–5:15 PM');

  const [storeAnnouncement, setStoreAnnouncementState] = useState(() =>
    readLocalJson('nissi_announcement', {
      text: '🌾 Fresh organic harvest arrived! Express delivery available across Jubilee Hills & Banjara Hills.',
      enabled: true
    })
  );

  // Role isolation aligned with database RLS helpers (is_management_user & is_staff_user)
  const isManagementUser = isManagementRole(supabaseAuthRole);
  const isStaffUser = isStaffRole(supabaseAuthRole);
  const isSupabaseAdmin = isManagementUser;
  const isAdminOrStaff = Boolean(isManagementUser || isStaffUser);

  const [isManagerMode, setIsManagerMode] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [productToDelete, setProductToDelete] = useState(null);
  const [riders, setRiders] = useState([]);

  // Sync Supabase Auth session & roles
  useEffect(() => {
    if (!isSupabaseConfigured) return undefined;

    let mounted = true;

    const applyAuthUser = (authSession) => {
      const user = authSession?.user || null;
      const role = user?.app_metadata?.role ? String(user.app_metadata.role).toLowerCase() : null;

      setSupabaseAuthUser(user);
      setSupabaseAuthRole(role);

      if (user && (isManagementRole(role) || isStaffRole(role))) {
        setIsLoggedIn(true);
        setLoginPromptMessage('');
        const savedCustomer = readLocalJson('nissi_user_session', null);
        if (!savedCustomer?.name) {
          setUserName(user.user_metadata?.full_name || user.email?.split('@')[0] || 'Store Team');
        }
        if (!savedCustomer?.phone && user.user_metadata?.phone) {
          setUserPhone(normalizePhoneDigits(user.user_metadata.phone));
        }
        fulfillPendingCartActionRef.current?.();
      } else if (!user) {
        setIsManagerMode(false);
        const savedCustomer = readLocalJson('nissi_user_session', null);
        setIsLoggedIn(Boolean(savedCustomer));
        if (!savedCustomer) {
          setUserName('');
          setUserPhone('');
        }
      }
    };

    const loadAuthSession = async () => {
      try {
        const authSession = await getCurrentAuthSession();
        if (mounted) applyAuthUser(authSession);
      } catch (error) {
        console.warn('Could not load Supabase Auth session:', error);
        if (mounted) applyAuthUser(null);
      }
    };

    loadAuthSession();

    const subscription = subscribeToAuthChanges((_event, authSession) => {
      if (mounted) applyAuthUser(authSession);
    });

    return () => {
      mounted = false;
      subscription?.unsubscribe();
    };
  }, []);

  // Load & subscribe to store_settings
  const applyStoreSettingsRow = useCallback((data) => {
    if (!data) return;
    setIsStoreOpen(Boolean(data.is_store_open));
    setIsHolidayClosed(Boolean(data.is_holiday_closed));
    setHolidayReason(data.holiday_reason || '');
    setEmergencyAvailable(Boolean(data.emergency_available));
    setStaffAvailable(Boolean(data.staff_available));
    if (data.normal_window) {
      setNormalWindow(data.normal_window);
    }
    if (typeof data.announcement_text === 'string') {
      const nextAnnouncement = {
        text: data.announcement_text,
        enabled: data.announcement_enabled ?? true
      };
      setStoreAnnouncementState(nextAnnouncement);
      writeLocalJson('nissi_announcement', nextAnnouncement);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return undefined;
    let mounted = true;

    fetchStoreSettingsFromSupabase().then((data) => {
      if (mounted && data) applyStoreSettingsRow(data);
    });

    const unsubscribe = subscribeToStoreSettings((row) => {
      if (mounted) applyStoreSettingsRow(row);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [applyStoreSettingsRow]);

  const updateStoreSettings = useCallback(async (changes) => {
    if (!isSupabaseConfigured) {
      if (typeof changes.is_store_open === 'boolean') setIsStoreOpen(changes.is_store_open);
      if (typeof changes.is_holiday_closed === 'boolean') setIsHolidayClosed(changes.is_holiday_closed);
      if (typeof changes.holiday_reason === 'string') setHolidayReason(changes.holiday_reason);
      if (typeof changes.emergency_available === 'boolean') setEmergencyAvailable(changes.emergency_available);
      if (typeof changes.staff_available === 'boolean') setStaffAvailable(changes.staff_available);
      if (typeof changes.normal_window === 'string') setNormalWindow(changes.normal_window);
      return true;
    }

    return updateStoreSettingsInSupabase(changes);
  }, []);

  // Purge legacy manager mode key
  useEffect(() => {
    try {
      localStorage.removeItem('nissi_manager_mode');
    } catch {}
  }, []);

  const toggleManagerMode = (overrideVal) => {
    if (!isManagementUser) {
      setIsManagerMode(false);
      return false;
    }
    setIsManagerMode((prev) => (typeof overrideVal === 'boolean' ? overrideVal : !prev));
    return true;
  };

  // Saved Addresses
  const [savedAddresses, setSavedAddresses] = useState(() => {
    const parsed = readLocalJson('nissi_saved_addresses', []);
    return Array.isArray(parsed) ? parsed : [];
  });

  useEffect(() => {
    writeLocalJson('nissi_saved_addresses', savedAddresses);
  }, [savedAddresses]);

  const addSavedAddress = useCallback((tag, address) => {
    const cleanAddr = String(address || '').trim();
    if (cleanAddr.length < 5) return false;
    setSavedAddresses((prev) => {
      const exists = prev.some((a) => a.address.toLowerCase() === cleanAddr.toLowerCase());
      if (exists) return prev;
      return [
        ...prev,
        {
          id: `addr-${Date.now()}`,
          tag: String(tag || '').trim() || (prev.length === 0 ? 'Home' : `Address ${prev.length + 1}`),
          address: cleanAddr
        }
      ];
    });
    return true;
  }, []);

  const deleteSavedAddress = useCallback((addressId) => {
    setSavedAddresses((prev) => prev.filter((a) => a.id !== addressId));
  }, []);

  // Favorites (persisted to localStorage)
  const [favorites, setFavorites] = useState(() => {
    const saved = readLocalJson('nissi_favorites_v1', ['prod-1', 'prod-3']);
    return Array.isArray(saved) ? saved : ['prod-1', 'prod-3'];
  });

  useEffect(() => {
    writeLocalJson('nissi_favorites_v1', favorites);
  }, [favorites]);

  const toggleFavorite = (productId) => {
    setFavorites((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  };

  // Utility modal & persisted utility receipts
  const [isUtilityModalOpen, setIsUtilityModalOpen] = useState(false);
  const [utilityType, setUtilityType] = useState('electricity');
  const [utilityTransactions, setUtilityTransactions] = useState(() => {
    const saved = readLocalJson('nissi_utility_txns_v1', []);
    return Array.isArray(saved) ? saved : [];
  });

  useEffect(() => {
    writeLocalJson('nissi_utility_txns_v1', utilityTransactions);
  }, [utilityTransactions]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    fetchUtilityTransactionsFromSupabase(clientToken, isManagementUser).then((rows) => {
      if (Array.isArray(rows) && rows.length > 0) {
        const mapped = rows.map((r) => ({
          id: r.id,
          serviceType: r.service_type,
          provider: r.provider,
          accountNumber: r.account_number,
          amount: Number(r.amount),
          customerPhone: r.customer_phone || '',
          status: r.status,
          referenceId: r.reference_id,
          createdAt: r.created_at
        }));
        setUtilityTransactions(mapped);
      }
    });
  }, [clientToken, isManagementUser]);

  const updateUtilityTransactionStatus = async (txnId, nextStatus) => {
    setUtilityTransactions((prev) =>
      prev.map((t) => (t.id === txnId ? { ...t, status: nextStatus } : t))
    );
    if (isSupabaseConfigured && isManagementUser) {
      return updateUtilityTransactionStatusInSupabase(txnId, nextStatus);
    }
    return true;
  };

  const submitUtilityTransaction = async ({ serviceType, provider, accountNumber, amount }) => {
    const numAmount = Number(amount);
    if (!accountNumber?.trim() || !Number.isFinite(numAmount) || numAmount <= 0) {
      return { success: false, error: 'Please enter valid account details and amount.' };
    }

    if (isSupabaseConfigured) {
      const row = await createUtilityTransactionInSupabase({
        serviceType,
        provider,
        accountNumber,
        amount: numAmount,
        customerPhone: userPhone,
        token: clientToken
      });
      if (row) {
        const mapped = {
          id: row.id,
          serviceType: row.service_type,
          provider: row.provider,
          accountNumber: row.account_number,
          amount: Number(row.amount),
          status: row.status,
          referenceId: row.reference_id,
          createdAt: row.created_at
        };
        setUtilityTransactions((prev) => [mapped, ...prev]);
        return { success: true, transaction: mapped };
      }
    }

    const fallbackRef = `UTIL-${Math.floor(100000 + Math.random() * 900000)}`;
    const localTxn = {
      id: fallbackRef,
      serviceType,
      provider,
      accountNumber: accountNumber.trim(),
      amount: numAmount,
      status: 'Submitted',
      referenceId: fallbackRef,
      createdAt: new Date().toISOString()
    };
    setUtilityTransactions((prev) => [localTxn, ...prev]);
    return { success: true, transaction: localTxn };
  };

  const openUtilityModal = (type = 'electricity') => {
    setUtilityType(type);
    setIsUtilityModalOpen(true);
  };

  const [activeView, setActiveView] = useState('home');

  // Products catalog
  const [products, setProducts] = useState(() => {
    const parsed = readLocalJson('nissi_products_v1', null);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const cleaned = parsed
        .filter((p) => p && p.category !== 'coconut' && !p.name?.toLowerCase().includes('coconut'))
        .map((p) => {
          const defaultProd = INITIAL_PRODUCTS.find((ip) => ip.id === p.id);
          const target = p.id === 'prod-4' && p.category === 'coconut' ? defaultProd : p;
          if (defaultProd?.variants && (!target.variants || target.variants.length === 0)) {
            return { ...target, variants: defaultProd.variants };
          }
          return target;
        });
      if (cleaned.length > 0) return cleaned;
    }
    return INITIAL_PRODUCTS;
  });

  // Cart
  const [cart, setCart] = useState(() => {
    const parsed = readLocalJson('nissi_cart_v1', []);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && item.category !== 'coconut' && !item.name?.toLowerCase().includes('coconut'))
      .map((item) => {
        const price = Number(item.price);
        const mrp = Number(item.mrp ?? item.price);
        const quantity = Number(item.quantity);
        const stock = Number(item.selectedVariant?.stock ?? item.stock);
        return {
          ...item,
          price: Number.isFinite(price) && price >= 0 ? price : 0,
          mrp: Number.isFinite(mrp) && mrp >= 0 ? mrp : 0,
          quantity: Number.isFinite(quantity) && quantity > 0 ? Math.floor(quantity) : 1,
          stock: Number.isFinite(stock) && stock >= 0 ? stock : 0
        };
      })
      .filter((item) => item.stock > 0);
  });
  const [isCartOpen, setIsCartOpen] = useState(false);

  useEffect(() => {
    writeLocalJson('nissi_cart_v1', cart);
  }, [cart]);

  // Subscriptions
  const [subscriptions, setSubscriptions] = useState(() => {
    const saved = readLocalJson('nissi_subscriptions_v1', null);
    if (Array.isArray(saved)) return saved;
    return isSupabaseConfigured
      ? []
      : [
          {
            id: 'sub-1',
            productId: 'prod-3',
            productName: 'Heritage Special Toned Fresh Milk',
            productNameTe: 'హెరిటేజ్ టోన్డ్ పాలు',
            unit: '500 ml Pouch',
            price: 32,
            quantity: 2,
            frequency: 'Daily',
            deliveryTime: '06:30 AM',
            status: 'Active',
            address: 'Doorstep Delivery',
            nextDelivery: 'Tomorrow, 06:30 AM',
            createdAt: new Date().toISOString()
          }
        ];
  });

  const [isSubscriptionModalOpen, setIsSubscriptionModalOpen] = useState(false);
  const [subscriptionTargetProduct, setSubscriptionTargetProduct] = useState(null);

  useEffect(() => {
    writeLocalJson('nissi_subscriptions_v1', subscriptions);
  }, [subscriptions]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    fetchSubscriptionsFromSupabase(clientToken, isManagementUser).then((rows) => {
      if (Array.isArray(rows) && rows.length > 0) {
        const mapped = rows.map((r) => ({
          id: r.id,
          customerName: r.customer_name,
          phone: r.phone,
          productId: r.product_id,
          productName: r.product_name,
          productNameTe: r.product_name_te,
          unit: r.unit,
          price: Number(r.price),
          quantity: Number(r.quantity),
          frequency: r.frequency,
          deliveryTime: r.delivery_time,
          status: r.status,
          address: r.address,
          nextDelivery: r.next_delivery,
          createdAt: r.created_at
        }));
        setSubscriptions(mapped);
      }
    });
  }, [clientToken, isManagementUser]);

  const openSubscriptionModal = (product = null) => {
    setSubscriptionTargetProduct(product);
    setIsSubscriptionModalOpen(true);
  };

  const addSubscription = async ({
    product,
    quantity = 1,
    frequency = 'Daily',
    deliveryTime = '06:30 AM',
    address = ''
  }) => {
    if (!product) return null;
    const chosenAddr = address.trim() || savedAddresses[0]?.address || 'Doorstep Delivery';
    const nextDelivery = computeNextDeliveryLabel(frequency, deliveryTime);
    const newSub = {
      id: `sub-${Date.now()}`,
      customerName: userName || 'Valued Customer',
      phone: userPhone || '',
      productId: product.id,
      productName: product.name,
      productNameTe: product.nameTe || product.name,
      unit: product.unit,
      price: product.price,
      quantity,
      frequency,
      deliveryTime,
      status: 'Active',
      address: chosenAddr,
      nextDelivery,
      createdAt: new Date().toISOString()
    };

    setSubscriptions((prev) => [newSub, ...prev]);

    if (isSupabaseConfigured) {
      await createSubscriptionInSupabase(newSub, clientToken).catch(() => {});
    }

    return newSub;
  };

  const toggleSubscriptionStatus = async (subId) => {
    let targetStatus = 'Active';
    setSubscriptions((prev) =>
      prev.map((s) => {
        if (s.id === subId) {
          targetStatus = s.status === 'Active' ? 'Paused' : 'Active';
          return { ...s, status: targetStatus };
        }
        return s;
      })
    );
    if (isSupabaseConfigured) {
      if (isManagementUser) {
        await updateSubscriptionStatusByAdminInSupabase(subId, targetStatus).catch(() => {});
      } else {
        await updateSubscriptionStatusInSupabase(subId, clientToken, targetStatus).catch(() => {});
      }
    }
  };

  const cancelSubscription = async (subId) => {
    setSubscriptions((prev) => prev.filter((s) => s.id !== subId));
    if (isSupabaseConfigured) {
      if (isManagementUser) {
        await deleteSubscriptionByAdminInSupabase(subId).catch(() => {});
      } else {
        await deleteSubscriptionInSupabase(subId, clientToken).catch(() => {});
      }
    }
  };

  // Orders & Customer Tracking Tokens
  const [customerOrderTokens, setCustomerOrderTokens] = useState(() => {
    const saved = readLocalJson('nissi_order_tokens_v1', []);
    return Array.isArray(saved) ? saved : [];
  });

  useEffect(() => {
    writeLocalJson('nissi_order_tokens_v1', customerOrderTokens);
  }, [customerOrderTokens]);

  const [orders, setOrders] = useState(() => {
    const saved = readLocalJson('nissi_orders_v1', []);
    return Array.isArray(saved) ? saved : [];
  });
  const [activeOrderId, setActiveOrderId] = useState(() => {
    const saved = readLocalJson('nissi_orders_v1', []);
    return Array.isArray(saved) && saved[0]?.id ? saved[0].id : '';
  });
  const [selectedProduct, setSelectedProduct] = useState(null);

  const setStoreAnnouncement = (newVal) => {
    setStoreAnnouncementState((prev) => {
      const nextVal = typeof newVal === 'function' ? newVal(prev) : newVal;
      writeLocalJson('nissi_announcement', nextVal);
      if (isSupabaseConfigured && isManagementUser) {
        updateStoreSettingsInSupabase({
          announcement_text: nextVal.text || '',
          announcement_enabled: Boolean(nextVal.enabled)
        }).catch(() => {});
      }
      return nextVal;
    });
  };

  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Coupons & Cart Totals (recomputed dynamically when cart changes)
  const [appliedCouponCode, setAppliedCouponCode] = useState(null);
  const [couponError, setCouponError] = useState('');

  const {
    cartSubtotal,
    cartItemCount,
    activeCoupon: appliedCoupon,
    couponDropReason,
    discountAmount,
    discountedSubtotal,
    deliveryFee,
    amountNeededForFreeDelivery,
    grandTotal
  } = useMemo(() => calculateCartTotals(cart, appliedCouponCode), [cart, appliedCouponCode]);

  const effectiveCouponError = couponError || couponDropReason || '';

  const applyCoupon = (rawCode) => {
    const result = validateAndComputeCoupon(rawCode, cartSubtotal);
    setCouponError(result.error);
    if (!result.valid) return false;
    setAppliedCouponCode(result.coupon.code);
    return true;
  };

  const removeCoupon = () => {
    setAppliedCouponCode(null);
    setCouponError('');
  };

  const t = (key, fallbackText) => {
    if (language === 'te' && TELUGU_TRANSLATIONS[key]) {
      return TELUGU_TRANSLATIONS[key];
    }
    return fallbackText || key;
  };

  const addToCart = (product, qty = 1, selectedVariant = null) => {
    if (!isLoggedIn) {
      setLoginPromptMessage(
        'Please sign in with your mobile number to add items to your cart and place orders.'
      );
      const queuedAction = { product, qty, selectedVariant };
      pendingCartActionRef.current = queuedAction;
      setPendingCartAction(queuedAction);
      setIsLoginOpen(true);
      return false;
    }

    if (!isStoreOpen || isHolidayClosed) {
      return false;
    }

    let wasAdded = false;
    setCart((prevCart) => {
      const result = mergeCartItem(prevCart, product, qty, selectedVariant);
      wasAdded = result.added;
      return result.nextCart;
    });

    if (wasAdded) {
      setIsCartOpen(true);
    }
    return wasAdded;
  };

  const revalidateCouponAgainstCart = useCallback(
    (nextCart) => {
      if (!appliedCouponCode) return;
      const { cartSubtotal: nextSubtotal } = calculateCartTotals(nextCart, null);
      if (nextSubtotal <= 0) {
        setAppliedCouponCode(null);
        setCouponError('');
        return;
      }
      const check = validateAndComputeCoupon(appliedCouponCode, nextSubtotal);
      if (!check.valid) {
        setAppliedCouponCode(null);
        setCouponError(check.error);
      }
    },
    [appliedCouponCode]
  );

  const updateCartQuantity = (cartItemIdOrProductId, delta) => {
    if (!isLoggedIn) {
      setLoginPromptMessage('Please sign in to update your cart.');
      setIsLoginOpen(true);
      return;
    }

    const rawDelta = Number(delta);
    if (!Number.isFinite(rawDelta) || rawDelta === 0) return;
    const safeDelta = rawDelta > 0 ? Math.floor(rawDelta) : Math.ceil(rawDelta);

    const nextCart = cart
      .map((item) => {
        const itemId = item.cartItemId || item.id;
        if (itemId !== cartItemIdOrProductId && item.id !== cartItemIdOrProductId) {
          return item;
        }

        const rawQuantity = Number(item.quantity);
        const currentQuantity = Number.isFinite(rawQuantity) && rawQuantity > 0 ? Math.floor(rawQuantity) : 0;

        const baseProduct = products.find((p) => p.id === item.id);
        const matchingLiveVariant = baseProduct?.variants?.find((v) => v.unit === item.unit);
        const rawStock = matchingLiveVariant?.stock ?? item.selectedVariant?.stock ?? baseProduct?.stock ?? item.stock;
        const stockLimit = Number(rawStock);

        if (!Number.isFinite(stockLimit) || stockLimit <= 0) {
          return null;
        }

        const safeStockLimit = Math.floor(stockLimit);
        const nextQty = currentQuantity + safeDelta;
        if (nextQty <= 0) return null;

        return {
          ...item,
          quantity: Math.min(nextQty, safeStockLimit),
          stock: safeStockLimit
        };
      })
      .filter(Boolean);

    setCart(nextCart);
    revalidateCouponAgainstCart(nextCart);
  };

  const removeFromCart = (cartItemIdOrProductId) => {
    const nextCart = cart.filter((item) => {
      const itemId = item.cartItemId || item.id;
      return itemId !== cartItemIdOrProductId && item.id !== cartItemIdOrProductId;
    });
    setCart(nextCart);
    revalidateCouponAgainstCart(nextCart);
  };

  const getItemQuantityInCart = (productId, selectedUnit = null) => {
    if (!selectedUnit) {
      return cart
        .filter((item) => item.id === productId)
        .reduce((sum, item) => sum + item.quantity, 0);
    }
    const matched = cart.find(
      (item) => item.id === productId && (item.unit === selectedUnit || item.selectedVariant?.unit === selectedUnit)
    );
    return matched ? matched.quantity : 0;
  };

  const clearCart = () => {
    setCart([]);
    setAppliedCouponCode(null);
    setCouponError('');
  };

  const fulfillPendingCartAction = useCallback(() => {
    const action = pendingCartActionRef.current || pendingCartAction;
    pendingCartActionRef.current = null;
    setPendingCartAction(null);

    if (!action?.product || !isStoreOpen || isHolidayClosed) {
      return false;
    }

    const { product, qty, selectedVariant } = action;
    let added = false;
    setCart((prevCart) => {
      const res = mergeCartItem(prevCart, product, qty, selectedVariant);
      added = res.added;
      return res.nextCart;
    });
    if (added) setIsCartOpen(true);
    return added;
  }, [pendingCartAction, isStoreOpen, isHolidayClosed]);

  useEffect(() => {
    fulfillPendingCartActionRef.current = fulfillPendingCartAction;
  }, [fulfillPendingCartAction]);

  const loginDirect = (phone, name = 'Valued Customer') => {
    const cleanP = normalizePhoneDigits(phone);
    const cleanN = String(name || '').trim() || 'Valued Customer';

    setUserPhone(cleanP);
    setUserName(cleanN);
    setIsLoggedIn(true);
    setIsLoginOpen(false);
    setLoginPromptMessage('');

    writeLocalJson('nissi_user_session', { phone: cleanP, name: cleanN });

    fulfillPendingCartAction();
  };

  const loginWithOtp = loginDirect;

  const logout = async () => {
    if (isSupabaseConfigured && supabaseAuthUser) {
      try {
        await signOutAuth();
      } catch (error) {
        console.warn('Failed to sign out from Supabase Auth:', error);
      }
    }

    setIsLoggedIn(false);
    setUserPhone('');
    setUserName('');
    pendingCartActionRef.current = null;
    setPendingCartAction(null);
    setLoginPromptMessage('');
    setIsManagerMode(false);
    clearCart();

    try {
      localStorage.removeItem('nissi_user_session');
    } catch {}

    setActiveView((curr) => (curr === 'admin' || curr === 'staff' ? 'home' : curr));
  };

  const lockAdminMode = async () => {
    if (isSupabaseConfigured && supabaseAuthUser) {
      try {
        await signOutAuth();
      } catch (error) {
        console.warn('Failed to lock management session:', error);
      }
    }

    setIsManagerMode(false);
    setActiveView((curr) => (curr === 'admin' || curr === 'staff' ? 'home' : curr));
  };

  const addNewProduct = async (productData) => {
    const newId = `prod-${Date.now()}`;
    const basePrice = Math.max(0, Number(productData.price) || 0);
    const baseMrp = Math.max(basePrice, Number(productData.mrp) || basePrice);
    const baseStock = Math.max(0, parseInt(productData.stock, 10) || 0);
    const baseThreshold = Math.max(1, parseInt(productData.lowStockThreshold, 10) || 5);
    const baseUnit = productData.unit?.trim() || '1 Unit';

    const cleanVariants =
      Array.isArray(productData.variants) && productData.variants.length > 0
        ? productData.variants.map((v) => ({
            unit: String(v.unit || baseUnit).trim(),
            price: Math.max(0, Number(v.price) || 0),
            mrp: Math.max(0, Number(v.mrp ?? v.price) || 0),
            stock: Math.max(0, parseInt(v.stock, 10) || 0),
            lowStockThreshold: baseThreshold
          }))
        : [{ unit: baseUnit, price: basePrice, mrp: baseMrp, stock: baseStock, lowStockThreshold: baseThreshold }];

    const primaryVariant = cleanVariants[0];

    const newProduct = {
      id: newId,
      name: productData.name?.trim() || 'New Kirana Item',
      nameTe: productData.nameTe?.trim() || productData.name?.trim() || '',
      category: productData.category || 'grocery',
      price: primaryVariant.price,
      mrp: primaryVariant.mrp,
      unit: primaryVariant.unit,
      stock: primaryVariant.stock,
      lowStockThreshold: baseThreshold,
      badge: productData.badge?.trim() || 'New Arrival',
      description: productData.description?.trim() || 'Freshly stocked at Nissi Super Stores.',
      image2D: productData.image2D?.trim() || '',
      fallbackEmoji: productData.fallbackEmoji?.trim() || '🛒',
      imageBg: productData.imageBg || '#F7F3EB',
      variants: cleanVariants
    };

    const syncResult = await saveProductToSupabase(newProduct);
    const finalProduct = syncResult?.variants?.length
      ? { ...newProduct, variants: syncResult.variants }
      : newProduct;

    setProducts((prev) => {
      const updated = [finalProduct, ...prev.filter((p) => p.id !== newId)];
      writeLocalJson('nissi_products_v1', updated);
      return updated;
    });

    return finalProduct;
  };

  const resetProductsToDefault = async () => {
    setProducts(INITIAL_PRODUCTS);
    try {
      localStorage.removeItem('nissi_products_v1');
    } catch {}
    if (isSupabaseConfigured && isManagementUser) {
      await Promise.all(
        INITIAL_PRODUCTS.filter((p) => !p.isUtility).map((prod) =>
          saveProductToSupabase(prod).catch(() => null)
        )
      );
      const [remoteProds, remoteVars] = await Promise.all([
        fetchProductsFromSupabase(),
        fetchProductVariantsFromSupabase()
      ]);
      if (remoteProds) {
        const { merged } = mergeProductsWithVariants(remoteProds, remoteVars, []);
        setProducts(merged);
        writeLocalJson('nissi_products_v1', merged);
      }
    }
  };

  const updateProductStock = (productId, newStock) => {
    const parsed = parseInt(newStock, 10);
    const stockVal = Number.isFinite(parsed) ? Math.max(0, parsed) : 0;

    let savedTarget = null;
    setProducts((prev) => {
      const updated = prev.map((p) => {
        if (p.id !== productId) return p;
        const updatedVariants = Array.isArray(p.variants) && p.variants.length > 0
          ? p.variants.map((v, idx) =>
              idx === 0 || v.unit === p.unit ? { ...v, stock: stockVal } : v
            )
          : p.variants;
        savedTarget = { ...p, stock: stockVal, variants: updatedVariants };
        return savedTarget;
      });
      writeLocalJson('nissi_products_v1', updated);
      return updated;
    });

    if (savedTarget) {
      saveProductToSupabase(savedTarget).catch(() => {});
    }
  };

  const editProduct = async (productId, updatedData) => {
    let savedTarget = null;
    setProducts((prev) => {
      const updated = prev.map((p) => {
        if (p.id !== productId) return p;

        const nextPrice =
          updatedData.price !== undefined && Number.isFinite(Number(updatedData.price))
            ? Math.max(0, Number(updatedData.price))
            : p.price;
        const nextMrp =
          updatedData.mrp !== undefined && Number.isFinite(Number(updatedData.mrp))
            ? Math.max(nextPrice, Number(updatedData.mrp))
            : p.mrp;
        const parsedStock = parseInt(updatedData.stock, 10);
        const nextStock = Number.isFinite(parsedStock) ? Math.max(0, parsedStock) : p.stock;
        const parsedThreshold = parseInt(updatedData.lowStockThreshold, 10);
        const nextThreshold = Number.isFinite(parsedThreshold)
          ? Math.max(1, parsedThreshold)
          : p.lowStockThreshold;
        const nextUnit = updatedData.unit !== undefined ? String(updatedData.unit).trim() || p.unit : p.unit;

        const nextVariants =
          Array.isArray(updatedData.variants) && updatedData.variants.length > 0
            ? updatedData.variants.map((v) => ({
                ...v,
                unit: String(v.unit || nextUnit).trim(),
                price: Math.max(0, Number(v.price) || 0),
                mrp: Math.max(0, Number(v.mrp ?? v.price) || 0),
                stock: Math.max(0, parseInt(v.stock, 10) || 0),
                lowStockThreshold: nextThreshold
              }))
            : Array.isArray(p.variants) && p.variants.length > 0
            ? p.variants.map((v, idx) =>
                idx === 0
                  ? { ...v, unit: nextUnit, price: nextPrice, mrp: nextMrp, stock: nextStock, lowStockThreshold: nextThreshold }
                  : v
              )
            : [{ unit: nextUnit, price: nextPrice, mrp: nextMrp, stock: nextStock, lowStockThreshold: nextThreshold }];

        const updatedProd = {
          ...p,
          ...updatedData,
          unit: nextVariants[0]?.unit || nextUnit,
          price: nextVariants[0]?.price ?? nextPrice,
          mrp: nextVariants[0]?.mrp ?? nextMrp,
          stock: nextVariants[0]?.stock ?? nextStock,
          lowStockThreshold: nextThreshold,
          variants: nextVariants
        };
        savedTarget = updatedProd;
        return updatedProd;
      });
      writeLocalJson('nissi_products_v1', updated);
      return updated;
    });

    if (savedTarget) {
      const res = await saveProductToSupabase(savedTarget);
      if (res?.variants?.length) {
        setProducts((prev) => {
          const updated = prev.map((p) => (p.id === productId ? { ...p, variants: res.variants } : p));
          writeLocalJson('nissi_products_v1', updated);
          return updated;
        });
      }
    }
  };

  const deleteProduct = async (productId) => {
    setProducts((prev) => {
      const updated = prev.filter((p) => p.id !== productId);
      writeLocalJson('nissi_products_v1', updated);
      return updated;
    });
    setCart((prev) => prev.filter((i) => i.id !== productId));
    await deleteProductFromSupabase(productId).catch((err) =>
      console.warn('Could not delete product from Supabase:', err)
    );
  };

  const duplicateProduct = async (productId) => {
    const existing = products.find((p) => p.id === productId);
    if (!existing) return null;

    const newId = `prod-${Date.now()}`;
    const clonedVariants = Array.isArray(existing.variants)
      ? existing.variants.map(({ variantId: _vid, id: _id, ...rest }) => ({ ...rest }))
      : undefined;

    const cloned = {
      ...existing,
      id: newId,
      name: `${existing.name} (Copy)`,
      stock: existing.stock ?? 10,
      variants: clonedVariants
    };

    const syncRes = await saveProductToSupabase(cloned);
    const finalCloned = syncRes?.variants?.length ? { ...cloned, variants: syncRes.variants } : cloned;

    setProducts((prev) => {
      const updated = [finalCloned, ...prev];
      writeLocalJson('nissi_products_v1', updated);
      return updated;
    });

    return finalCloned;
  };

  const playEmergencyChime = () => {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();

      const playTone = (freq, startTime, duration) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, startTime);
        gain.gain.setValueAtTime(0.25, startTime);
        gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startTime);
        osc.stop(startTime + duration);
      };

      const now = ctx.currentTime;
      playTone(587.33, now, 0.15);
      playTone(880.0, now + 0.18, 0.25);
    } catch {}
  };

  const verifyAndDeliverOrder = async (orderId, paymentMethodCollected = 'Doorstep UPI') => {
    const order = orders.find((o) => o.id === orderId);
    if (!order) return { success: false, message: 'Order not found.' };
    if (order.status === 'Delivered') return { success: true, message: 'Order already delivered.' };

    const doorstepRef = order.utr || createDoorstepReference();

    setOrders((prev) => {
      const updated = prev.map((ord) =>
        ord.id === orderId
          ? {
              ...ord,
              status: 'Delivered',
              paymentStatus: 'Paid',
              paymentMethod: ord.paymentMethod || paymentMethodCollected,
              utr: doorstepRef,
              deliveredAt: 'Just now',
              paidAt: ord.paidAt || 'Just now'
            }
          : ord
      );
      writeLocalJson('nissi_orders_v1', updated);
      return updated;
    });

    await Promise.all([
      updateOrderStatusInSupabase(orderId, 'Delivered'),
      updateOrderPaymentInSupabase(orderId, 'Paid', doorstepRef)
    ]);

    if (order.assignedRiderId) {
      const otherActive = orders.some(
        (o) =>
          o.id !== orderId &&
          o.assignedRiderId === order.assignedRiderId &&
          o.status !== 'Delivered' &&
          o.status !== 'Cancelled'
      );
      if (!otherActive) {
        updateRiderAvailability(order.assignedRiderId, 'available').catch(() => {});
      }
    }

    return { success: true, message: 'Order successfully marked as delivered and payment collected!' };
  };

  const createOrder = async (orderData) => {
    if (!isStoreOpen || isHolidayClosed) {
      return {
        success: false,
        message: holidayReason
          ? `Store is currently closed (${holidayReason}).`
          : 'Store is currently closed for online orders.'
      };
    }

    if (orderData.deliveryType === 'Emergency' && (!emergencyAvailable || !staffAvailable)) {
      return {
        success: false,
        message: '15-Minute Emergency delivery is currently unavailable. Please select Normal Delivery.'
      };
    }

    if (cart.length === 0) {
      return {
        success: false,
        message: 'Your cart is empty.'
      };
    }

    const cleanPincode = String(orderData.pincode || '').trim();
    const rawAddress = String(orderData.address || '').trim();
    const formattedAddress =
      cleanPincode && !rawAddress.includes(cleanPincode)
        ? `${rawAddress} - ${cleanPincode}`
        : rawAddress;

    // 1. Supabase-backed authoritative order path
    if (isSupabaseConfigured) {
      const secureItems = cart.map((item) => {
        if (item.selectedVariant?.variantId) {
          return {
            productId: item.id,
            variantId: item.selectedVariant.variantId,
            quantity: Math.floor(Number(item.quantity))
          };
        }

        const product = products.find((p) => p.id === item.id);
        const variants = Array.isArray(product?.variants) ? product.variants : [];
        const matchingVariant =
          variants.find((variant) => variant.unit === item.unit) ||
          (variants.length === 1 ? variants[0] : null);

        return {
          productId: item.id,
          variantId: matchingVariant?.variantId || matchingVariant?.id || null,
          quantity: Math.floor(Number(item.quantity))
        };
      });

      const missingVariant = secureItems.find((it) => !it.variantId);
      if (missingVariant) {
        return {
          success: false,
          message:
            'One or more items are not yet synced to the store database variants table. Please refresh the storefront or ask store admin to re-save the item.'
        };
      }

      const { order: secureOrder, error } = await createSecureOrderInSupabase({
        customerName: orderData.name || userName,
        phone: orderData.phone || userPhone,
        address: formattedAddress,
        pincode: cleanPincode,
        deliveryType: orderData.deliveryType || 'Normal',
        paymentMethod: orderData.paymentMethod || 'Doorstep UPI Scanner',
        items: secureItems,
        appliedCoupon: appliedCoupon ? appliedCoupon.code : null
      });

      if (!secureOrder) {
        return {
          success: false,
          message: error || 'Unable to place your order right now. Please check your cart and try again.'
        };
      }

      const mappedOrder = mapOrderRow(secureOrder, products);
      if (mappedOrder.customerAccessToken) {
        setCustomerOrderTokens((prev) => {
          const updated = [{ id: mappedOrder.id, token: mappedOrder.customerAccessToken }, ...prev.filter((t) => t.id !== mappedOrder.id)];
          writeLocalJson('nissi_order_tokens_v1', updated);
          return updated;
        });
      }

      if (orderData.deliveryType === 'Emergency') {
        playEmergencyChime();
      }

      // Refresh product & variant stock immediately after DB deduction
      Promise.all([fetchProductsFromSupabase(), fetchProductVariantsFromSupabase()]).then(
        ([remoteProds, remoteVars]) => {
          if (remoteProds) {
            const { merged } = mergeProductsWithVariants(remoteProds, remoteVars, []);
            setProducts(merged);
            writeLocalJson('nissi_products_v1', merged);
          }
        }
      );

      setOrders((prev) => {
        const updated = [mappedOrder, ...prev.filter((o) => o.id !== mappedOrder.id)];
        writeLocalJson('nissi_orders_v1', updated);
        return updated;
      });

      setActiveOrderId(mappedOrder.id);
      clearCart();
      removeCoupon();
      setActiveView('tracking');
      addSavedAddress('', formattedAddress);

      return { success: true, order: mappedOrder };
    }

    // 2. Local / Offline Fallback Path (when Supabase .env is not configured)
    for (const cartItem of cart) {
      const prod = products.find((p) => p.id === cartItem.id);
      const variants = getProductVariants(prod);
      const vMatch = variants.find((v) => v.unit === cartItem.unit) || variants[0];
      const availableStock = Number(vMatch?.stock ?? prod?.stock ?? 0);
      if (availableStock < cartItem.quantity) {
        return {
          success: false,
          message: `Insufficient stock for ${cartItem.name} (${availableStock} available).`
        };
      }
    }

    const totals = calculateCartTotals(cart, appliedCouponCode);
    const localOrderId = `ORD-${Date.now().toString().slice(-6)}`;
    const nowIso = new Date().toISOString();

    const newLocalOrder = {
      id: localOrderId,
      customerName: String(orderData.name || userName || 'Customer').trim(),
      phone: String(orderData.phone || userPhone || '').trim(),
      address: formattedAddress,
      pincode: cleanPincode,
      items: cart.map((c) => ({ ...c, productId: c.id })),
      subtotal: totals.cartSubtotal,
      discountAmount: totals.discountAmount,
      appliedCoupon: totals.activeCoupon?.code || null,
      deliveryFee: totals.deliveryFee,
      totalAmount: totals.grandTotal,
      deliveryType: orderData.deliveryType || 'Normal',
      status: 'Placed',
      placedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      deliveryWindow: orderData.deliveryType === 'Emergency' ? 'Within 15 Mins' : normalWindow.replace(/^Normal\s+/i, ''),
      isEmergency: orderData.deliveryType === 'Emergency',
      paymentMethod: orderData.paymentMethod || 'Doorstep UPI Scanner',
      paymentStatus: 'Unpaid (Collect at Doorstep)',
      upiId: PAYMENT_CONFIG?.upiId || 'abicharan07@axl',
      utr: '',
      paymentProof: null,
      assignedRider: null,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    // Deduct local stock atomically
    setProducts((prev) => {
      const updated = prev.map((prod) => {
        const orderedForProd = cart.filter((c) => c.id === prod.id);
        if (orderedForProd.length === 0) return prod;

        let nextVariants = prod.variants;
        if (Array.isArray(prod.variants) && prod.variants.length > 0) {
          nextVariants = prod.variants.map((v) => {
            const match = orderedForProd.find((c) => c.unit === v.unit);
            return match ? { ...v, stock: Math.max(0, Number(v.stock) - match.quantity) } : v;
          });
        }

        const totalOrdered = orderedForProd.reduce((sum, c) => sum + c.quantity, 0);
        const primaryStock = nextVariants?.[0]?.stock ?? Math.max(0, Number(prod.stock) - totalOrdered);

        return { ...prod, stock: primaryStock, variants: nextVariants };
      });
      writeLocalJson('nissi_products_v1', updated);
      return updated;
    });

    if (orderData.deliveryType === 'Emergency') {
      playEmergencyChime();
    }

    setOrders((prev) => {
      const updated = [newLocalOrder, ...prev];
      writeLocalJson('nissi_orders_v1', updated);
      return updated;
    });

    setActiveOrderId(newLocalOrder.id);
    clearCart();
    removeCoupon();
    setActiveView('tracking');
    addSavedAddress('', formattedAddress);

    return { success: true, order: newLocalOrder };
  };

  const refreshProductsAndVariants = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    const [remoteProds, remoteVars] = await Promise.all([
      fetchProductsFromSupabase(),
      fetchProductVariantsFromSupabase()
    ]);
    if (remoteProds) {
      setProducts((prev) => {
        const { merged } = mergeProductsWithVariants(remoteProds, remoteVars, prev);
        writeLocalJson('nissi_products_v1', merged);
        return merged;
      });
    }
  }, []);

  const updateOrderStatus = (orderId, newStatus) => {
    const target = orders.find((o) => o.id === orderId);
    const wasCancelled = target?.status === 'Cancelled';

    setOrders((prev) => {
      const updated = prev.map((ord) =>
        ord.id === orderId
          ? {
              ...ord,
              status: newStatus,
              deliveredAt: newStatus === 'Delivered' ? ord.deliveredAt || 'Just now' : ord.deliveredAt
            }
          : ord
      );
      writeLocalJson('nissi_orders_v1', updated);
      return updated;
    });

    if (!isSupabaseConfigured && newStatus === 'Cancelled' && !wasCancelled && target?.items?.length) {
      setProducts((prev) => {
        const restored = restoreOrderStockInProducts(prev, target.items);
        writeLocalJson('nissi_products_v1', restored);
        return restored;
      });
    }

    updateOrderStatusInSupabase(orderId, newStatus).then((ok) => {
      if (ok && newStatus === 'Cancelled' && !wasCancelled) {
        refreshProductsAndVariants();
      }
    });
  };

  const cancelOrder = async (orderId) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (!targetOrder) return { success: false, message: 'Order not found.' };
    if (!['Placed', 'Confirmed', 'Preparing'].includes(targetOrder.status)) {
      return { success: false, message: 'Order cannot be cancelled once packed or dispatched.' };
    }

    if (isAdminOrStaff) {
      updateOrderStatus(orderId, 'Cancelled');
      return { success: true };
    }

    if (isSupabaseConfigured) {
      const tokenEntry = customerOrderTokens.find((t) => t.id === orderId);
      const token = targetOrder.customerAccessToken || tokenEntry?.token;
      if (!token) {
        return { success: false, message: 'Missing order verification token for cancellation.' };
      }

      const { order, error } = await cancelCustomerOrderInSupabase(orderId, token);
      if (!order) {
        return { success: false, message: error || 'Unable to cancel order right now.' };
      }

      const mapped = mapOrderRow(order, products);
      setOrders((prev) => {
        const updated = prev.map((o) => (o.id === orderId ? mapped : o));
        writeLocalJson('nissi_orders_v1', updated);
        return updated;
      });
      refreshProductsAndVariants();
      return { success: true };
    }

    // Local demo fallback: cancel & restore local stock atomically
    setOrders((prev) => {
      const updated = prev.map((o) => (o.id === orderId ? { ...o, status: 'Cancelled' } : o));
      writeLocalJson('nissi_orders_v1', updated);
      return updated;
    });
    setProducts((prev) => {
      const restored = restoreOrderStockInProducts(prev, targetOrder.items);
      writeLocalJson('nissi_products_v1', restored);
      return restored;
    });
    return { success: true };
  };

  const reorderOrder = (order) => {
    if (!order?.items?.length) return { addedCount: 0, skippedItems: [] };
    if (!isLoggedIn) {
      setLoginPromptMessage('Please sign in with your mobile number to re-order items.');
      setIsLoginOpen(true);
      return { addedCount: 0, skippedItems: [], requiresLogin: true };
    }
    if (!isStoreOpen || isHolidayClosed) {
      return { addedCount: 0, skippedItems: [], storeClosed: true };
    }

    let addedCount = 0;
    const skippedItems = [];

    setCart((prevCart) => {
      let next = prevCart;
      order.items.forEach((orderItem) => {
        const prodId = orderItem.productId || orderItem.id;
        const catalogProduct = products.find((p) => p.id === prodId);
        if (!catalogProduct || catalogProduct.isUtility) {
          skippedItems.push(orderItem.name || prodId);
          return;
        }

        const variants = getProductVariants(catalogProduct);
        const matchingVariant =
          variants.find((v) => v.unit === orderItem.unit) || variants[0] || null;
        const result = mergeCartItem(next, catalogProduct, orderItem.quantity || 1, matchingVariant);
        if (result.added) {
          next = result.nextCart;
          addedCount += 1;
        } else {
          skippedItems.push(catalogProduct.name);
        }
      });
      return next;
    });

    if (addedCount > 0) setIsCartOpen(true);
    return { addedCount, skippedItems };
  };

  const updateOrderPaymentStatus = (orderId, newStatus, newUtr = '') => {
    setOrders((prev) => {
      const updated = prev.map((ord) => {
        if (ord.id === orderId) {
          return {
            ...ord,
            paymentStatus: newStatus,
            utr: newUtr || ord.utr,
            paidAt: newStatus === 'Paid' ? ord.paidAt || 'Just now' : ord.paidAt
          };
        }
        return ord;
      });
      writeLocalJson('nissi_orders_v1', updated);
      return updated;
    });

    updateOrderPaymentInSupabase(orderId, newStatus, newUtr);
  };

  const assignOrderToRider = async (orderId, riderId) => {
    const rider = riders.find((r) => r.id === riderId);
    if (!rider) return false;
    const riderLabel = rider.phone ? `${rider.name} (${rider.phone})` : rider.name;

    setOrders((prev) => {
      const updated = prev.map((ord) =>
        ord.id === orderId
          ? {
              ...ord,
              assignedRiderId: rider.id,
              assignedRider: riderLabel,
              status: ord.status === 'Placed' ? 'Confirmed' : ord.status
            }
          : ord
      );
      writeLocalJson('nissi_orders_v1', updated);
      return updated;
    });

    if (isSupabaseConfigured) {
      const updatedRow = await assignOrderToRiderInSupabase(orderId, rider);
      if (updatedRow) {
        const mapped = mapOrderRow(updatedRow, products);
        setOrders((prev) => {
          const updated = prev.map((o) => (o.id === orderId ? mapped : o));
          writeLocalJson('nissi_orders_v1', updated);
          return updated;
        });
      }
      fetchRidersFromSupabase().then((list) => {
        if (Array.isArray(list)) setRiders(list);
      });
    }
    return true;
  };

  const updateRiderAvailability = async (riderId, status) => {
    setRiders((prev) => prev.map((r) => (r.id === riderId ? { ...r, status } : r)));
    if (isSupabaseConfigured) {
      return updateRiderStatusInSupabase(riderId, status);
    }
    return true;
  };

  // Load products, variants & realtime subscriptions
  useEffect(() => {
    if (!isSupabaseConfigured) return undefined;

    Promise.all([fetchProductsFromSupabase(), fetchProductVariantsFromSupabase()]).then(
      ([remoteProducts, remoteVariants]) => {
        if (remoteProducts && remoteProducts.length > 0) {
          setProducts((prev) => {
            const { merged, localOnly } = mergeProductsWithVariants(
              remoteProducts,
              remoteVariants,
              prev
            );
            localOnly.forEach((localProd) => {
              saveProductToSupabase(localProd).catch(() => {});
            });
            writeLocalJson('nissi_products_v1', merged);
            return merged;
          });
        }
      }
    );

    const unsubscribeProducts = subscribeToProducts((payload) => {
      if (payload?.eventType === 'DELETE' && payload?.old?.id) {
        const deletedId = String(payload.old.id);
        setProducts((prev) => {
          const updated = prev.filter((p) => p.id !== deletedId);
          writeLocalJson('nissi_products_v1', updated);
          return updated;
        });
        setCart((prev) => prev.filter((i) => i.id !== deletedId));
        return;
      }

      if (payload?.new) {
        const row = payload.new;
        const mappedProd = {
          id: row.id,
          name: row.name,
          nameTe: row.name_te || row.nameTe || row.name,
          category: row.category,
          price: Number(row.price),
          mrp: Number(row.mrp || row.price),
          unit: row.unit,
          stock: Number(row.stock),
          lowStockThreshold: Number(row.low_stock_threshold ?? row.lowStockThreshold ?? 5),
          badge: row.badge || '',
          description: row.description || '',
          image2D: row.image_2d || row.image2D || '',
          fallbackEmoji: row.fallback_emoji || row.fallbackEmoji || '🛒',
          imageBg: row.image_bg || row.imageBg || '#F5F5F0'
        };

        setProducts((prev) => {
          const exists = prev.some((p) => p.id === mappedProd.id);
          const updated = exists
            ? prev.map((p) => (p.id === mappedProd.id ? { ...p, ...mappedProd } : p))
            : [mappedProd, ...prev];
          writeLocalJson('nissi_products_v1', updated);
          return updated;
        });
      }
    });

    const unsubscribeVariants = subscribeToProductVariants(() => {
      fetchProductVariantsFromSupabase().then((remoteVariants) => {
        if (!Array.isArray(remoteVariants)) return;
        setProducts((prev) => {
          const { merged } = mergeProductsWithVariants(prev, remoteVariants, []);
          writeLocalJson('nissi_products_v1', merged);
          return merged;
        });
      });
    });

    return () => {
      unsubscribeProducts();
      unsubscribeVariants();
    };
  }, []);

  const productsRef = useRef(products);
  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  const refreshCustomerOrders = useCallback(async () => {
    if (!isSupabaseConfigured || isAdminOrStaff || customerOrderTokens.length === 0) return false;
    const remoteCustomerOrders = await fetchCustomerOrdersFromSupabase(
      customerOrderTokens,
      productsRef.current
    );
    if (Array.isArray(remoteCustomerOrders)) {
      setOrders(remoteCustomerOrders);
      writeLocalJson('nissi_orders_v1', remoteCustomerOrders);
      return true;
    }
    return false;
  }, [isAdminOrStaff, customerOrderTokens]);

  const hasPendingCustomerOrders = orders.some(
    (o) => o.status !== 'Delivered' && o.status !== 'Cancelled'
  );

  // Load orders scoped by role (Management/Staff via RLS vs Customer via secret tokens + live polling) + riders
  useEffect(() => {
    if (!isSupabaseConfigured) return undefined;

    if (isAdminOrStaff) {
      fetchOrdersFromSupabase(productsRef.current)
        .then((remoteOrders) => {
          if (!Array.isArray(remoteOrders)) return;
          setOrders(remoteOrders);
          writeLocalJson('nissi_orders_v1', remoteOrders);
        })
        .catch((err) => console.error('Failed to load orders:', err));

      fetchRidersFromSupabase().then((list) => {
        if (Array.isArray(list)) setRiders(list);
      });

      const unsubscribeOrders = subscribeToOrders((payload) => {
        if (payload?.eventType === 'DELETE' && payload?.old?.id) {
          setOrders((prev) => {
            const updated = prev.filter((o) => o.id !== payload.old.id);
            writeLocalJson('nissi_orders_v1', updated);
            return updated;
          });
          return;
        }

        if (payload?.new) {
          const mapped = mapOrderRow(payload.new, productsRef.current);
          if (!mapped) return;
          setOrders((prev) => {
            const exists = prev.some((o) => o.id === mapped.id);
            const updated = exists
              ? prev.map((o) => (o.id === mapped.id ? { ...o, ...mapped } : o))
              : [mapped, ...prev];
            writeLocalJson('nissi_orders_v1', updated);
            return updated;
          });
        }
      });

      return () => {
        unsubscribeOrders();
      };
    }

    if (customerOrderTokens.length > 0) {
      refreshCustomerOrders();

      if (activeView === 'tracking' || hasPendingCustomerOrders) {
        const pollTimer = setInterval(() => {
          refreshCustomerOrders();
        }, 15000);
        return () => clearInterval(pollTimer);
      }
    }

    return undefined;
  }, [isAdminOrStaff, customerOrderTokens, activeView, hasPendingCustomerOrders, refreshCustomerOrders]);

  const activeOrder = orders.find((o) => o.id === activeOrderId) || orders[0] || null;

  return (
    <StoreContext.Provider
      value={{
        isSupabaseConfigured,
        language,
        setLanguage,
        t,
        isLoggedIn,
        supabaseAuthUser,
        supabaseAuthRole,
        isSupabaseAdmin,
        isManagementUser,
        isStaffUser,
        userPhone,
        userName,
        isAdminOrStaff,
        isLoginOpen,
        setIsLoginOpen,
        loginPromptMessage,
        setLoginPromptMessage,
        loginDirect,
        loginWithOtp,
        logout,
        lockAdminMode,
        savedAddresses,
        setSavedAddresses,
        addSavedAddress,
        deleteSavedAddress,
        favorites,
        toggleFavorite,
        isUtilityModalOpen,
        setIsUtilityModalOpen,
        utilityType,
        openUtilityModal,
        utilityTransactions,
        submitUtilityTransaction,
        updateUtilityTransactionStatus,
        isStoreOpen,
        setIsStoreOpen,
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
        updateStoreSettings,
        activeView,
        setActiveView,
        products,
        cart,
        isCartOpen,
        setIsCartOpen,
        addToCart,
        updateCartQuantity,
        removeFromCart,
        clearCart,
        cartSubtotal,
        cartItemCount,
        deliveryFee,
        MIN_ORDER_FREE_DELIVERY,
        amountNeededForFreeDelivery,
        grandTotal,
        appliedCoupon,
        couponError: effectiveCouponError,
        applyCoupon,
        removeCoupon,
        discountAmount,
        discountedSubtotal,
        PROMO_COUPONS,
        orders,
        activeOrderId,
        setActiveOrderId,
        activeOrder,
        createOrder,
        cancelOrder,
        refreshCustomerOrders,
        reorderOrder,
        updateOrderStatus,
        updateOrderPaymentStatus,
        riders,
        assignOrderToRider,
        updateRiderAvailability,
        updateProductStock,
        addNewProduct,
        editProduct,
        deleteProduct,
        duplicateProduct,
        storeAnnouncement,
        setStoreAnnouncement,
        verifyAndDeliverOrder,
        playEmergencyChime,
        resetProductsToDefault,
        selectedProduct,
        setSelectedProduct,
        selectedCategory,
        setSelectedCategory,
        searchQuery,
        setSearchQuery,
        PAYMENT_CONFIG,
        subscriptions,
        setSubscriptions,
        isSubscriptionModalOpen,
        setIsSubscriptionModalOpen,
        subscriptionTargetProduct,
        setSubscriptionTargetProduct,
        openSubscriptionModal,
        addSubscription,
        toggleSubscriptionStatus,
        cancelSubscription,
        isManagerMode,
        toggleManagerMode,
        isQuickAddOpen,
        setIsQuickAddOpen,
        productToDelete,
        setProductToDelete,
        getProductVariants,
        getItemQuantityInCart
      }}
    >
      {children}
    </StoreContext.Provider>
  );
};

export const useStore = () => {
  const context = useContext(StoreContext);
  if (!context) {
    return {
      products: [],
      cart: [],
      orders: [],
      riders: [],
      subscriptions: [],
      utilityTransactions: [],
      favorites: [],
      savedAddresses: [],
      isStoreOpen: true,
      t: (_k, fb) => fb || '',
      PAYMENT_CONFIG: PAYMENT_CONFIG || { upiId: 'abicharan07@axl', payeeName: 'Nissi Super Stores', qrCodeUrl: '/payment-qr.jpeg' },
      openSubscriptionModal: () => {},
      addSubscription: () => {},
      toggleSubscriptionStatus: () => {},
      cancelSubscription: () => {},
      isManagerMode: false,
      isManagementUser: false,
      isStaffUser: false,
      toggleManagerMode: () => {},
      isQuickAddOpen: false,
      setIsQuickAddOpen: () => {},
      productToDelete: null,
      setProductToDelete: () => {},
      getProductVariants: () => [],
      getItemQuantityInCart: () => 0
    };
  }
  return context;
};
