import React, { useState } from 'react';
import { Search, Plus, Minus, Heart, Zap, Mic, Trash2, Settings, Bell, Sparkles, CheckCircle2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { getFrequentOrderItems } from '../utils/storeHelpers';

export default function ProductGrid() {
  const {
    products,
    selectedCategory,
    setSelectedCategory,
    searchQuery,
    setSearchQuery,
    addToCart,
    updateCartQuantity,
    setSelectedProduct,
    isStoreOpen,
    isHolidayClosed,
    favorites,
    toggleFavorite,
    openUtilityModal,
    t,
    language,
    setIsQuickAddOpen,
    setProductToDelete,
    isManagerMode,
    toggleManagerMode,
    isManagementUser,
    getProductVariants,
    getItemQuantityInCart,
    orders,
    stockAlerts,
    requestRestockAlert,
    restockedBannerItems,
    dismissRestockedBanner
  } = useStore();

  const [selectedVariants, setSelectedVariants] = useState({});
  const [failedImages, setFailedImages] = useState({});
  const [isListening, setIsListening] = useState(false);
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState('');

  const canAcceptOrders = isStoreOpen && !isHolidayClosed;
  const frequentItems = getFrequentOrderItems(orders, products, 6);

  const handleVoiceSearch = () => {
    setVoiceNotice('');
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceNotice(
        language === 'te'
          ? 'మీ బ్రౌజర్‌లో వాయిస్ సెర్చ్ అందుబాటులో లేదు. దయచేసి Chrome లేదా Edge వాడండి.'
          : 'Voice search is not supported in this browser. Please use Google Chrome or Microsoft Edge.'
      );
      return;
    }

    if (isListening) return;

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = language === 'te' ? 'te-IN' : 'en-IN';
      recognition.continuous = false;
      recognition.interimResults = false;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        if (transcript) {
          // Clean trailing periods or commas commonly returned by speech-to-text
          const cleaned = transcript.replace(/[.,!?]+$/, '').trim();
          setSearchQuery(cleaned);
        }
        setIsListening(false);
      };

      recognition.onerror = (event) => {
        console.warn('Speech recognition status:', event.error);
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognition.start();
    } catch (err) {
      console.error('Failed to start voice recognition:', err);
      setIsListening(false);
    }
  };

  const handleImageError = (id) => {
    setFailedImages((prev) => ({ ...prev, [id]: true }));
  };

  const filteredProducts = products.filter((prod) => {
    if (!prod) return false;
    if (showFavoritesOnly && !favorites.includes(prod.id)) return false;
    const matchesCategory =
      selectedCategory === 'all' || prod.category === selectedCategory;
    const q = (searchQuery || '').trim().toLowerCase();
    if (!q) return matchesCategory;

    const nameStr = (prod.name || '').toLowerCase();
    const nameTeStr = (prod.nameTe || '').toLowerCase();
    const descStr = (prod.description || '').toLowerCase();
    const matchesSearch = nameStr.includes(q) || nameTeStr.includes(q) || descStr.includes(q);
    return matchesCategory && matchesSearch;
  });

  return (
    <div className="w-full space-y-6">
      {/* Search Bar & Grid Header */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4 bg-cardcream/80 p-3 sm:p-4 rounded-2xl sm:rounded-crate border border-hairline shadow-xs">
        <div className="relative flex-1 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-soft/60" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('searchPlaceholder', language === 'te' ? 'సరుకులు వెతకండి (బియ్యం, పాలు, స్నాక్స్)...' : 'Search products (rice, milk, snacks)...')}
              className="w-full pl-10 pr-16 py-2.5 bg-paper rounded-xl text-xs sm:text-sm font-sans text-ink placeholder:text-ink-soft/50 border border-hairline focus:outline-none focus:border-forest shadow-inner"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-soft hover:text-ink font-semibold"
              >
                Clear
              </button>
            )}
          </div>

          {/* Bilingual Voice Search Button */}
          <button
            type="button"
            onClick={handleVoiceSearch}
            title={language === 'te' ? 'వాయిస్ సెర్చ్ (మాట్లాడండి)' : 'Voice Search (Speak now)'}
            className={`px-3 py-2.5 rounded-xl transition-all flex items-center gap-1.5 text-xs font-bold shrink-0 shadow-xs ${
              isListening
                ? 'bg-kumkum text-white animate-pulse ring-2 ring-kumkum/40'
                : 'bg-paper hover:bg-saffron-base/20 text-ink border border-hairline hover:border-saffron-base'
            }`}
          >
            {isListening ? (
              <>
                <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                <Mic className="w-4 h-4 text-white" />
                <span className="hidden sm:inline text-[11px] font-mono tracking-tight">
                  {language === 'te' ? 'వింటున్నాము...' : 'Listening...'}
                </span>
              </>
            ) : (
              <>
                <Mic className="w-4 h-4 text-forest" />
                <span className="hidden sm:inline text-[11px]">
                  {language === 'te' ? 'వాయిస్' : 'Voice'} ({language === 'te' ? 'TE' : 'EN'})
                </span>
              </>
            )}
          </button>

          {/* Favorites Filter Toggle */}
          <button
            type="button"
            onClick={() => setShowFavoritesOnly((prev) => !prev)}
            title="Show favorite items"
            className={`px-2.5 py-2.5 rounded-xl transition-all flex items-center gap-1.5 text-xs font-bold shrink-0 border cursor-pointer ${
              showFavoritesOnly
                ? 'bg-kumkum text-paper border-kumkum shadow-xs'
                : 'bg-paper border-hairline text-ink-soft hover:text-kumkum'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${showFavoritesOnly ? 'fill-paper text-paper' : ''}`} />
            <span className="hidden sm:inline">{favorites.length}</span>
          </button>

          {/* Store Manager Controls (Strictly Authorized Store Owner / Manager Only) */}
          {isManagementUser && (
            <>
              <button
                type="button"
                onClick={() => setIsQuickAddOpen(true)}
                className="px-3 py-2.5 bg-forest text-paper hover:bg-forest/90 rounded-xl transition-all flex items-center gap-1.5 text-xs font-bold shrink-0 shadow-xs active:scale-95 cursor-pointer"
                title="Add New Product to Storefront"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span className="hidden sm:inline">{language === 'te' ? 'సరుకు జోడించు' : 'Add Item'}</span>
              </button>

              <button
                type="button"
                onClick={() => toggleManagerMode()}
                className={`px-2.5 py-2.5 rounded-xl transition-all flex items-center gap-1 text-xs font-bold shrink-0 border cursor-pointer ${
                  isManagerMode
                    ? 'bg-saffron-base/20 border-saffron-base text-ink ring-2 ring-saffron-base/30'
                    : 'bg-paper border-hairline text-ink-soft hover:text-ink'
                }`}
                title="Toggle Store Manager Mode to Delete or Add items"
              >
                <Settings className={`w-3.5 h-3.5 ${isManagerMode ? 'text-forest animate-spin-slow' : 'text-ink-soft'}`} />
                <span className="hidden md:inline">{isManagerMode ? 'Manager Mode: ON' : 'Manage'}</span>
              </button>
            </>
          )}
        </div>
        <div className="text-xs text-ink-soft font-medium px-1 sm:px-2 shrink-0 flex items-center gap-2">
          <span>Showing <span className="text-forest font-bold">{filteredProducts.length}</span> fresh items</span>
          {isManagementUser && isManagerMode && (
            <span className="text-[10px] bg-forest/15 text-forest font-bold px-2 py-0.5 rounded-full border border-forest/20">
              ● Edit & Delete Enabled
            </span>
          )}
        </div>
      </div>

      {voiceNotice && (
        <div className="mb-3 p-2.5 bg-saffron-base/15 border border-saffron-base/40 rounded-xl text-xs font-semibold text-ink flex items-center justify-between">
          <span>{voiceNotice}</span>
          <button
            type="button"
            onClick={() => setVoiceNotice('')}
            className="text-[11px] font-bold text-forest hover:underline ml-3 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {restockedBannerItems?.length > 0 && (
        <div className="mb-4 p-3 bg-forest text-paper rounded-2xl text-xs font-semibold flex items-center justify-between gap-2 shadow-sm animate-fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-saffron-highlight shrink-0" />
            <span>
              Back in stock! {restockedBannerItems.map((item) => item.name).join(', ')} can now be added to your cart.
            </span>
          </div>
          <button
            type="button"
            onClick={dismissRestockedBanner}
            className="px-2.5 py-1 bg-paper/15 hover:bg-paper/25 rounded-lg text-[11px] font-bold cursor-pointer shrink-0"
          >
            Got it
          </button>
        </div>
      )}

      {/* Buy Again Shelf (Frequent Customer Items) */}
      {frequentItems.length > 0 && selectedCategory === 'all' && !searchQuery && !showFavoritesOnly && (
        <div className="mb-5 p-3.5 bg-hero-gradient border border-hairline rounded-2xl space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-serif font-bold text-ink">
              <Sparkles className="w-3.5 h-3.5 text-saffron-base" />
              <span>{language === 'te' ? 'మళ్ళీ కొనండి (మీ రెగ్యులర్ సరుకులు)' : 'Buy Again • Your Frequent Essentials'}</span>
            </div>
            <span className="text-[10px] text-ink-soft font-semibold">1-Tap Add</span>
          </div>
          <div className="flex items-center gap-2.5 overflow-x-auto pb-1 no-scrollbar">
            {frequentItems.map(({ product, variant }) => {
              const displayUnit = variant?.unit || product.unit;
              const displayPrice = variant?.price ?? product.price;
              const inCartQty = getItemQuantityInCart(product.id, displayUnit);
              return (
                <div
                  key={`${product.id}-${displayUnit}`}
                  className="shrink-0 w-44 p-2.5 bg-paper border border-hairline rounded-xl flex items-center justify-between gap-2 shadow-2xs"
                >
                  <div
                    onClick={() => setSelectedProduct(product)}
                    className="min-w-0 cursor-pointer flex-1"
                  >
                    <p className="font-serif font-bold text-[11px] text-ink truncate">
                      {language === 'te' && product.nameTe ? product.nameTe : product.name}
                    </p>
                    <p className="text-[10px] text-ink-soft truncate">
                      {displayUnit} • <strong className="text-ink font-mono">₹{displayPrice}</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!canAcceptOrders}
                    onClick={() => addToCart(product, 1, variant)}
                    className={`px-2 py-1.5 rounded-lg text-[10px] font-bold shrink-0 cursor-pointer ${
                      canAcceptOrders
                        ? 'bg-saffron-gradient text-ink hover:brightness-105'
                        : 'bg-ink/10 text-ink-soft/50 cursor-not-allowed'
                    }`}
                  >
                    {inCartQty > 0 ? `+1 (${inCartQty})` : '+ Add'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Empty Search Result */}
      {filteredProducts.length === 0 && (
        <div className="text-center py-16 bg-cardcream/40 rounded-crate border border-dashed border-hairline p-8 animate-fade-in">
          <div className="text-4xl mb-3">🧺</div>
          <h3 className="text-base font-serif font-semibold text-ink mb-1">
            {showFavoritesOnly
              ? 'No favorite items match your current filter'
              : searchQuery
              ? `No products found matching "${searchQuery}"`
              : selectedCategory !== 'all'
              ? `No products found in category "${selectedCategory}"`
              : 'No products available right now'}
          </h3>
          <p className="text-xs text-ink-soft max-w-sm mx-auto">
            Try searching another category like Grocery, Snacks, Milk, Pickles, Pooja items or Utility Bills.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {showFavoritesOnly && (
              <button
                onClick={() => setShowFavoritesOnly(false)}
                className="px-4 py-2 bg-forest text-paper rounded-xl text-xs font-bold shadow-sm cursor-pointer"
              >
                Show All Items
              </button>
            )}
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="px-4 py-2 bg-saffron-gradient text-ink rounded-xl text-xs font-bold shadow-sm"
              >
                Clear Search
              </button>
            )}
            {selectedCategory !== 'all' && (
              <button
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('all');
                }}
                className="px-4 py-2 bg-paper border border-hairline hover:border-forest text-ink rounded-xl text-xs font-bold shadow-sm"
              >
                Show All Categories
              </button>
            )}
          </div>
        </div>
      )}

      {/* Product Cards Grid: 2-column on mobile, responsive up to 4-column on desktop */}
      <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4 md:gap-6">
        {filteredProducts.map((product) => {
          const variants = getProductVariants(product);
          const hasVariants = variants.length > 1;
          const activeVariantIndex = selectedVariants[product.id] ?? 0;
          const activeVariant = variants[activeVariantIndex] || variants[0];
          const activeUnit = activeVariant?.unit || product.unit;
          const activePrice = activeVariant?.price ?? product.price;
          const activeMrp = activeVariant?.mrp ?? product.mrp ?? activePrice;
          const activeStock = activeVariant?.stock ?? product.stock;
          const activeCartItemId = `${product.id}-${activeUnit.replace(/\s+/g, '')}`;

          const cartQty = getItemQuantityInCart(product.id, activeUnit);
          const isFav = favorites.includes(product.id);
          const isImgFailed = failedImages[product.id];
          const discountPct =
            activeMrp && activeMrp > activePrice
              ? Math.round(((activeMrp - activePrice) / activeMrp) * 100)
              : 0;

          let stockBadgeText = t('inStock', 'In Stock');
          let stockBadgeStyle = 'bg-forest/10 text-forest border-forest/30';
          let isOutOfStock = false;

          if (activeStock === 0) {
            stockBadgeText = t('outOfStock', 'Out of Stock');
            stockBadgeStyle = 'bg-kumkum/10 text-kumkum border-kumkum/30';
            isOutOfStock = true;
          } else if (activeStock <= product.lowStockThreshold) {
            stockBadgeText = `${activeStock} left`;
            stockBadgeStyle = 'bg-saffron-base/20 text-ink font-bold border-saffron-base/40';
          }

          return (
            <div
              key={product.id}
              className="group relative bg-cardcream border border-hairline rounded-2xl sm:rounded-crate p-3 sm:p-4 flex flex-col justify-between transition-all duration-200 hover:shadow-crate-hover hover:-translate-y-0.5"
            >
              <div>
                {/* Top Badge Rail & Favorite Button */}
                <div className="flex items-center justify-between gap-1 mb-2">
                  <div className="flex items-center gap-1 flex-wrap">
                    <span
                      className={`px-1.5 sm:px-2.5 py-0.5 rounded-full text-[10px] sm:text-[11px] font-semibold border transition-colors ${stockBadgeStyle}`}
                    >
                      {stockBadgeText}
                    </span>
                    {discountPct > 0 && (
                      <span className="px-1.5 sm:px-2 py-0.5 rounded-full text-[10px] font-bold bg-kumkum text-paper shadow-2xs">
                        {discountPct}% OFF
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {isManagementUser && isManagerMode && !product.isUtility && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setProductToDelete(product);
                        }}
                        className="p-1.5 bg-kumkum/10 hover:bg-kumkum/25 text-kumkum rounded-full border border-kumkum/30 transition-colors cursor-pointer"
                        title="Delete Product from Store"
                      >
                        <Trash2 className="w-3.5 h-3.5 stroke-[2.2]" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleFavorite(product.id)}
                      className="p-1.5 bg-paper/90 rounded-full border border-hairline text-ink-soft hover:text-kumkum transition-colors shrink-0"
                      title="Toggle Favorite"
                    >
                      <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-kumkum text-kumkum' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* 2D High-Res Product Image Container - h-36 on mobile for clear visibility */}
                <div
                  onClick={() => {
                    if (product.isUtility) {
                      openUtilityModal(product.utilityType);
                    } else {
                      setSelectedProduct({ ...product, initialVariantIndex: activeVariantIndex });
                    }
                  }}
                  className="w-full h-36 sm:h-44 rounded-xl sm:rounded-2xl flex items-center justify-center p-2 mb-2 sm:mb-3 cursor-pointer relative overflow-hidden transition-transform group-hover:scale-[1.02] border border-hairline/40 shadow-xs"
                  style={{ backgroundColor: product.imageBg || '#F5F5F0' }}
                >
                  {product.image2D && !isImgFailed ? (
                    <img
                      src={product.image2D}
                      alt={product.name}
                      onError={() => handleImageError(product.id)}
                      className="w-full h-full object-cover rounded-lg sm:rounded-xl transition-transform duration-300 group-hover:scale-105"
                      loading="lazy"
                    />
                  ) : (
                    <div className="text-4xl sm:text-6xl drop-shadow-sm select-none">
                      {product.fallbackEmoji || '🌾'}
                    </div>
                  )}

                  {product.isUtility && (
                    <div className="absolute inset-0 bg-ink/30 backdrop-blur-xs flex items-center justify-center text-paper font-bold text-[10px] sm:text-xs p-1 text-center">
                      <span>Pay Bill / Recharge</span>
                    </div>
                  )}
                </div>

                {/* Product Title & Active Unit */}
                <h3
                  onClick={() =>
                    product.isUtility
                      ? openUtilityModal(product.utilityType)
                      : setSelectedProduct({ ...product, initialVariantIndex: activeVariantIndex })
                  }
                  className="font-serif font-bold text-sm sm:text-base text-ink mb-0.5 group-hover:text-forest transition-colors cursor-pointer line-clamp-1"
                >
                  {language === 'te' && product.nameTe ? product.nameTe : product.name}
                </h3>
                <span className="text-[11px] sm:text-xs text-ink-soft font-sans font-medium block mb-1">
                  {activeUnit}
                </span>

                {/* Interactive Pack Size Pills for Multi-Variant Products */}
                {hasVariants && (
                  <div className="my-2">
                    <div className="text-[10px] text-ink-soft/80 font-bold uppercase tracking-wider mb-1">
                      {language === 'te' ? 'ప్యాక్ పరిమాణం ఎంచుకోండి:' : 'Pack Size:'}
                    </div>
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none" onClick={(e) => e.stopPropagation()}>
                      {variants.map((v, vIdx) => {
                        const isSelected = vIdx === activeVariantIndex;
                        const vQty = getItemQuantityInCart(product.id, v.unit);
                        return (
                          <button
                            key={v.unit}
                            type="button"
                            onClick={() => setSelectedVariants((prev) => ({ ...prev, [product.id]: vIdx }))}
                            className={`px-2 py-1 rounded-lg text-[10px] font-semibold tracking-tight whitespace-nowrap transition-all border shrink-0 cursor-pointer ${
                              isSelected
                                ? 'bg-forest text-paper border-forest shadow-xs font-bold ring-1 ring-forest/30 scale-[1.02]'
                                : 'bg-paper text-ink hover:bg-cardcream border-hairline hover:border-forest/40'
                            }`}
                            title={`${v.unit} - ₹${v.price}`}
                          >
                            <span>{v.unit}</span>
                            {vQty > 0 && (
                              <span className={`ml-1 px-1 py-0.2 rounded-full text-[9px] ${isSelected ? 'bg-saffron-base text-ink font-bold' : 'bg-forest text-paper'}`}>
                                {vQty}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <p className="hidden sm:block text-xs text-ink-soft font-sans mb-3 line-clamp-2 leading-relaxed">
                  {product.description}
                </p>
              </div>

              {/* Price & Cart Stepper Actions */}
              <div className="pt-2 border-t border-hairline/60 flex items-center justify-between gap-1.5 mt-1">
                <div>
                  {product.isUtility ? (
                    <span className="font-serif font-bold text-xs sm:text-sm text-forest">0% Fee</span>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-1.5 leading-tight">
                      <span className="font-serif font-bold text-base sm:text-lg text-ink">
                        ₹{activePrice}
                      </span>
                      {activeMrp > activePrice && (
                        <span className="text-[10px] sm:text-xs text-ink-soft/40 line-through">
                          ₹{activeMrp}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Cart Quantity Controls / Add Button */}
                {product.isUtility ? (
                  <button
                    onClick={() => openUtilityModal(product.utilityType)}
                    className="px-3 sm:px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-bold bg-forest text-paper hover:bg-forest-soft transition-all flex items-center gap-1 shrink-0"
                  >
                    <Zap className="w-3.5 h-3.5 text-saffron-highlight" /> Pay
                  </button>
                ) : isOutOfStock ? (
                  <button
                    type="button"
                    onClick={() => requestRestockAlert(product.id)}
                    disabled={(stockAlerts || []).includes(product.id)}
                    className={`px-2.5 sm:px-3 py-2 min-h-[38px] rounded-xl text-[10px] sm:text-xs font-bold border shrink-0 flex items-center gap-1 transition-colors cursor-pointer ${
                      (stockAlerts || []).includes(product.id)
                        ? 'bg-forest/10 text-forest border-forest/25 cursor-default'
                        : 'bg-kumkum/10 hover:bg-kumkum/20 text-kumkum border-kumkum/30'
                    }`}
                    title="Get notified in-app when restocked"
                  >
                    <Bell className="w-3 h-3" />
                    <span>{(stockAlerts || []).includes(product.id) ? 'Alert Set' : 'Notify Me'}</span>
                  </button>
                ) : cartQty > 0 ? (
                  <div className="flex items-center bg-forest text-paper rounded-xl shadow-xs overflow-hidden p-0.5 border border-hairline shrink-0 min-h-[38px]">
                    <button
                      onClick={() => updateCartQuantity(activeCartItemId, -1)}
                      className="p-2 sm:p-1.5 hover:bg-forest-soft active:scale-95 transition-all min-w-[32px] flex items-center justify-center"
                      aria-label="Decrease quantity"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-1.5 sm:px-2 text-xs font-bold font-mono min-w-[18px] text-center">
                      {cartQty}
                    </span>
                    <button
                      onClick={() => updateCartQuantity(activeCartItemId, 1)}
                      className="p-2 sm:p-1.5 hover:bg-forest-soft active:scale-95 transition-all min-w-[32px] flex items-center justify-center"
                      disabled={cartQty >= activeStock}
                      aria-label="Increase quantity"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => addToCart(product, 1, activeVariant)}
                    disabled={!canAcceptOrders || isOutOfStock}
                    className={`px-3 sm:px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1 shadow-xs active:scale-95 shrink-0 ${
                      canAcceptOrders && !isOutOfStock
                        ? 'bg-saffron-gradient hover:brightness-105 text-ink'
                        : 'bg-ink/10 text-ink-soft/40 cursor-not-allowed'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>{canAcceptOrders ? t('addToCart', 'ADD') : 'Closed'}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
