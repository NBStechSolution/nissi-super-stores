-- ==============================================================================
-- NISSI SUPER STORES - LOCAL / INITIAL DATABASE SEED
-- Ensures store_settings row id=1 and initial catalog products + purchasable
-- product_variants exist idempotently.
-- ==============================================================================

INSERT INTO public.store_settings (
  id,
  is_store_open,
  is_holiday_closed,
  holiday_reason,
  emergency_available,
  staff_available,
  normal_window,
  announcement_text,
  announcement_enabled
)
VALUES (
  1,
  true,
  false,
  '',
  true,
  true,
  'Normal 2:15–5:15 PM',
  '🌾 Fresh organic harvest arrived! Express delivery available across Jubilee Hills & Banjara Hills.',
  true
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.products (id, name, name_te, category, price, mrp, unit, stock, low_stock_threshold, badge, description, image_2d, fallback_emoji, image_bg)
VALUES
  ('prod-1', 'Sona Masoori Raw Rice', 'సోనా మసూరి బియ్యం', 'grocery', 340, 380, '5 kg Bag', 24, 5, 'Popular', 'Premium long-grain aged raw rice directly sourced from local rice mills.', 'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=600&q=80', '🌾', '#F7F3EB'),
  ('prod-2', 'Unpolished Toor Dal (Yellow Lentils)', 'కందిపప్పు', 'grocery', 155, 175, '1 kg Pack', 12, 5, 'Best Quality', 'Protein-rich unpolished yellow split pulses free from added colors.', 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=600&q=80', '🟡', '#FDF6E2'),
  ('prod-6', 'Aachi Guntur Red Chilli Powder', 'గుంటూరు కారం పొడి', 'grocery', 85, 95, '200g Box', 18, 5, 'Fiery Spice', 'Fiery spice ground from hand-picked sun-dried Guntur chillies.', 'https://images.unsplash.com/photo-1596040033229-a9821ebd058d?auto=format&fit=crop&w=600&q=80', '🌶️', '#FCEBEA'),
  ('prod-13', 'Kurkure Masala Munch Crispy Puffs', 'కుర్‌కురే మసాలా మంచ్', 'snacks', 20, 20, '85g Pack', 45, 10, 'Best Seller', 'Crispy crunchy corn puff snack seasoned with chatpata Indian spices.', 'https://images.unsplash.com/photo-1621447504864-d8686e12698c?auto=format&fit=crop&w=600&q=80', '🍿', '#FFF0E5'),
  ('prod-14', 'Lay''s Classic Salted Potato Chips', 'లేస్ క్లాసిక్ పొటాటో చిప్స్', 'snacks', 20, 20, '50g Pack', 32, 8, 'Crunchy', 'Crispy thin sliced potato chips seasoned with sea salt.', 'https://images.unsplash.com/photo-1566478989037-eec170784d0b?auto=format&fit=crop&w=600&q=80', '🥔', '#FFFBE6'),
  ('prod-15', 'Haldiram''s Nagpur Bhujia Sev', 'హల్దీరామ్స్ నాగ్పూర్ భుజియా', 'snacks', 55, 60, '150g Pouch', 18, 5, 'Spicy Sev', 'Authentic spicy moth bean and chickpea flour crispy bhujia sev.', 'https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=600&q=80', '🥨', '#FAF3E0'),
  ('prod-16', 'Britannia Good Day Cashew Butter Biscuits', 'బ్రిటానియా గుడ్ డే బిస్కెట్లు', 'snacks', 30, 30, '120g Family Pack', 25, 6, 'Tea Time', 'Rich crunchy butter cookies topped with real roasted cashew nuts.', 'https://images.unsplash.com/photo-1558961363-fa8fdf82db35?auto=format&fit=crop&w=600&q=80', '🍪', '#F7EFE2'),
  ('prod-17', 'Cadbury Dairy Milk Silk Chocolate Bar', 'కాడ్‌బరీ డైరీ మిల్క్ సిల్క్', 'snacks', 90, 100, '60g Bar', 14, 4, 'Sweet Treat', 'Smooth, creamy milk chocolate bar melting seamlessly in your mouth.', 'https://images.unsplash.com/photo-1511381939415-e44015466834?auto=format&fit=crop&w=600&q=80', '🍫', '#F3E5F5'),
  ('prod-18', 'Parle-G Gold Glucose Biscuits', 'పార్లే-జి గ్లూకోజ్ బిస్కెట్లు', 'snacks', 10, 10, '100g Pack', 50, 10, 'Daily Classic', 'India''s favorite energy-packed glucose biscuits for morning chai.', 'https://images.unsplash.com/photo-1590080875515-8a3a8dc5735e?auto=format&fit=crop&w=600&q=80', '🍪', '#FFF8E1'),
  ('prod-3', 'Heritage Special Toned Fresh Milk', 'హెరిటేజ్ టోన్డ్ పాలు', 'milk', 32, 34, '500 ml Pouch', 18, 6, 'Fresh Daily', 'Pasteurized homogenised toned milk delivered fresh every morning.', 'https://images.unsplash.com/photo-1550583724-b2692b85b150?auto=format&fit=crop&w=600&q=80', '🥛', '#EBF4FC'),
  ('prod-10', 'Amul Pure Cow Ghee Jar', 'అముల్ ఆవు నెయ్యి', 'milk', 330, 350, '500 ml Jar', 8, 4, 'Pure Ghee', 'Golden granular cow ghee crafted using classic butter churning methods.', 'https://images.unsplash.com/photo-1631451095765-2c91616fc9e6?auto=format&fit=crop&w=600&q=80', '🧈', '#FFF9E6'),
  ('prod-7', 'Thums Up Cold Carbonated Drink', 'థమ్స్ అప్ కూల్ డ్రింక్ (750మి.లీ)', 'drinks', 40, 40, '750 ml Bottle', 35, 10, 'Chilled', 'Strong carbonated soft drink with an energetic fizzy flavor.', 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?auto=format&fit=crop&w=600&q=80', '🥤', '#F0EAF5'),
  ('prod-5', 'Amul Real Milk Vanilla Ice Cream Tub', 'అముల్ వెనిల్లా ఐస్ క్రీమ్ (1లీ)', 'icecreams', 190, 210, '1 Litre Tub', 0, 3, 'Out of Stock', 'Rich creamy vanilla ice cream prepared with 100% real milk cream.', 'https://images.unsplash.com/photo-1570197788417-0e82375c9371?auto=format&fit=crop&w=600&q=80', '🍦', '#FFF6E9'),
  ('prod-8', 'Priya Avakaya Spicy Mango Pickle', 'ప్రియ ఆవకాయ మామిడికాయ పచ్చడి', 'pickles', 135, 150, '500g Jar', 9, 3, 'Authentic', 'Traditional Andhra spicy raw mango pickle made with pure sesame oil.', 'https://images.unsplash.com/photo-1534422298391-e4f8c172dddb?auto=format&fit=crop&w=600&q=80', '🫙', '#FCF3D7'),
  ('prod-9', 'Mysore Sandal Premium Agarbatti', 'మైసూర్ శాండల్ అగరబత్తి', 'pooja', 65, 75, '1 Pack (100 Sticks)', 15, 5, 'Divine Aroma', 'Pure sandalwood fragrant incense sticks for daily pooja rituals.', 'https://images.unsplash.com/photo-1608571423902-eed4a5ad8108?auto=format&fit=crop&w=600&q=80', '🪔', '#F5EFE6'),
  ('prod-4', 'Pure Desi Cow Ghee', 'స్వచ్ఛమైన ఆవు నెయ్యి', 'grocery', 320, 350, '500 ml Jar', 18, 4, '100% Pure', 'Traditional golden bilona-churned cow ghee with rich grainy texture and divine aroma.', 'https://images.unsplash.com/photo-1589927986089-35812388d1f4?auto=format&fit=crop&w=600&q=80', '🧈', '#FFFBEB')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.product_variants (product_id, unit, price, mrp, stock, low_stock_threshold, is_active)
VALUES
  ('prod-1', '1 kg Pack', 72, 80, 35, 5, true),
  ('prod-1', '5 kg Bag', 340, 380, 24, 5, true),
  ('prod-1', '10 kg Bag', 670, 750, 15, 5, true),
  ('prod-1', '25 kg Bag', 1650, 1850, 8, 5, true),
  ('prod-2', '500g Pack', 80, 90, 20, 5, true),
  ('prod-2', '1 kg Pack', 155, 175, 12, 5, true),
  ('prod-2', '2 kg Pack', 305, 345, 8, 5, true),
  ('prod-6', '100g Pack', 45, 50, 25, 5, true),
  ('prod-6', '200g Box', 85, 95, 18, 5, true),
  ('prod-6', '500g Pack', 205, 230, 10, 5, true),
  ('prod-13', '85g Pack', 20, 20, 45, 10, true),
  ('prod-14', '50g Pack', 20, 20, 32, 8, true),
  ('prod-15', '150g Pouch', 55, 60, 18, 5, true),
  ('prod-15', '400g Family Pack', 135, 150, 12, 5, true),
  ('prod-15', '1 kg Jumbo', 310, 350, 6, 5, true),
  ('prod-16', '120g Family Pack', 30, 30, 25, 6, true),
  ('prod-17', '60g Bar', 90, 100, 14, 4, true),
  ('prod-18', '100g Pack', 10, 10, 50, 10, true),
  ('prod-3', '500 ml Pouch', 32, 34, 18, 6, true),
  ('prod-3', '1 Litre (2 Pouches)', 64, 68, 15, 6, true),
  ('prod-10', '200 ml Jar', 145, 155, 15, 4, true),
  ('prod-10', '500 ml Jar', 330, 350, 8, 4, true),
  ('prod-10', '1 Litre Tin', 640, 690, 5, 4, true),
  ('prod-7', '750 ml Bottle', 40, 40, 35, 10, true),
  ('prod-5', '1 Litre Tub', 190, 210, 0, 3, true),
  ('prod-8', '300g Glass Jar', 90, 100, 14, 3, true),
  ('prod-8', '500g Jar', 135, 150, 9, 3, true),
  ('prod-8', '1 kg Tub', 260, 290, 5, 3, true),
  ('prod-9', '1 Pack (100 Sticks)', 65, 75, 15, 5, true),
  ('prod-4', '200 ml Jar', 140, 150, 12, 4, true),
  ('prod-4', '500 ml Jar', 320, 350, 18, 4, true),
  ('prod-4', '1 Litre Tin', 620, 680, 7, 4, true)
ON CONFLICT (product_id, unit) DO NOTHING;
