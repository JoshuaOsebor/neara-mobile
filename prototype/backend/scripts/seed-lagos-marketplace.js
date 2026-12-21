require("dotenv").config();
require("./assert-local-database")();

const bcrypt = require("bcrypt");
const ensureSchema = require("../config/ensureSchema");
const pool = require("../config/db");

const FUTURE_MONTHS = 9;
const DEFAULT_PASSWORD = "NearaLagosSeed123!";
const PASSWORD_HASH_ROUNDS = 8;

const IMAGE_POOLS = {
  beauty: [
    "https://images.unsplash.com/photo-1522335789203-aabd1fc54bc9?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1596462502278-27bfdc403348?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1512496015851-a90fb38ba796?auto=format&fit=crop&w=1200&q=80",
  ],
  electronics: [
    "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1580910051074-3eb694886505?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1583394838336-acd977736f90?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1546868871-7041f2a55e12?auto=format&fit=crop&w=1200&q=80",
  ],
  fashion: [
    "https://images.unsplash.com/photo-1445205170230-053b83016050?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1591561954557-26941169b49e?auto=format&fit=crop&w=1200&q=80",
  ],
  food: [
    "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1551782450-a2132b4ba21d?auto=format&fit=crop&w=1200&q=80",
  ],
  grocery: [
    "https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1583258292688-d0213dc5a3a8?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1506617564039-2f3b650b7010?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1573246123716-6b1782bfc499?auto=format&fit=crop&w=1200&q=80",
  ],
  home: [
    "https://images.unsplash.com/photo-1484101403633-562f891dc89a?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1555041469-a586c61ea9bc?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1493666438817-866a91353ca9?auto=format&fit=crop&w=1200&q=80",
  ],
  pharmacy: [
    "https://images.unsplash.com/photo-1587854692152-cbe660dbde88?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1471864190281-a93a3070b6de?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1576602975754-0f44ae8fe7d4?auto=format&fit=crop&w=1200&q=80",
  ],
};

const STORES = [
  {
    slug: "lekki-fresh",
    store_name: "Lekki Fresh Basket",
    category: "Grocery",
    area: "Lekki Phase 1",
    address: "11 Admiralty Way, Lekki Phase 1, Lagos",
    latitude: 6.4471,
    longitude: 3.4722,
    phone_number: "+234 803 500 1101",
    description:
      "Neighborhood grocery on Admiralty Way with daily fruit restock, breakfast staples, and same-day island dispatch.",
    productProfile: "grocery",
  },
  {
    slug: "ajah-market",
    store_name: "Ajah Market House",
    category: "Grocery",
    area: "Ajah",
    address: "24 Ado Road, Ajah, Lagos",
    latitude: 6.4698,
    longitude: 3.5852,
    phone_number: "+234 803 500 1102",
    description:
      "Ajah family grocery with pantry packs, frozen proteins, and value-size detergents for weekly shopping.",
    productProfile: "grocery",
  },
  {
    slug: "ikoyi-platter",
    store_name: "Ikoyi Platter Kitchen",
    category: "Restaurant",
    area: "Ikoyi",
    address: "18 Awolowo Road, Ikoyi, Lagos",
    latitude: 6.4548,
    longitude: 3.4384,
    phone_number: "+234 803 500 1103",
    description:
      "Premium kitchen in Ikoyi serving rice bowls, grilled proteins, and office lunch trays with fast dispatch.",
    productProfile: "food",
  },
  {
    slug: "vi-grill",
    store_name: "VI Grill & Bites",
    category: "Restaurant",
    area: "Victoria Island",
    address: "7 Adeola Odeku Street, Victoria Island, Lagos",
    latitude: 6.4281,
    longitude: 3.4219,
    phone_number: "+234 803 500 1104",
    description:
      "Victoria Island quick-serve grill for shawarma, pizza slices, small chops, and chilled drinks.",
    productProfile: "food",
  },
  {
    slug: "yaba-gadgets",
    store_name: "Yaba Gadget Hub",
    category: "Electronics",
    area: "Yaba",
    address: "43 Herbert Macaulay Way, Yaba, Lagos",
    latitude: 6.5095,
    longitude: 3.3711,
    phone_number: "+234 803 500 1105",
    description:
      "Campus-friendly gadget store with smartphones, chargers, earbuds, and budget accessories.",
    productProfile: "electronics",
  },
  {
    slug: "surulere-style",
    store_name: "Surulere Style Loft",
    category: "Fashion",
    area: "Surulere",
    address: "56 Adeniran Ogunsanya Street, Surulere, Lagos",
    latitude: 6.4969,
    longitude: 3.3537,
    phone_number: "+234 803 500 1106",
    description:
      "Streetwear and casual fashion boutique in Surulere with ready-to-wear men and women collections.",
    productProfile: "fashion",
  },
  {
    slug: "ikeja-digital",
    store_name: "Ikeja Digital Point",
    category: "Electronics",
    area: "Ikeja",
    address: "19 Obafemi Awolowo Way, Ikeja, Lagos",
    latitude: 6.6031,
    longitude: 3.3515,
    phone_number: "+234 803 500 1107",
    description:
      "Computer Village-adjacent outlet for phones, earbuds, power banks, and daily tech essentials.",
    productProfile: "electronics",
  },
  {
    slug: "maryland-pharmacy",
    store_name: "Maryland Care Pharmacy",
    category: "Pharmacy",
    area: "Maryland",
    address: "9 Mobolaji Bank Anthony Way, Maryland, Lagos",
    latitude: 6.5741,
    longitude: 3.3677,
    phone_number: "+234 803 500 1108",
    description:
      "Licensed neighborhood pharmacy with family care, vitamins, first aid, and wellness essentials.",
    productProfile: "pharmacy",
  },
  {
    slug: "gbagada-freshmart",
    store_name: "Gbagada Freshmart",
    category: "Grocery",
    area: "Gbagada",
    address: "34 Gbagada Expressway, Gbagada, Lagos",
    latitude: 6.5527,
    longitude: 3.3896,
    phone_number: "+234 803 500 1109",
    description:
      "Everyday grocery in Gbagada with dry goods, beverages, and household supplies for busy homes.",
    productProfile: "grocery",
  },
  {
    slug: "festac-home",
    store_name: "Festac Home Essentials",
    category: "Home",
    area: "Festac",
    address: "15 23 Road, Festac Town, Lagos",
    latitude: 6.4692,
    longitude: 3.2825,
    phone_number: "+234 803 500 1110",
    description:
      "Festac home store offering cookware, bedsheets, cleaning kits, and compact storage solutions.",
    productProfile: "home",
  },
  {
    slug: "ogudu-beauty",
    store_name: "Ogudu Beauty Cabinet",
    category: "Beauty",
    area: "Ogudu",
    address: "28 Ogudu Road, Ogudu, Lagos",
    latitude: 6.5719,
    longitude: 3.3929,
    phone_number: "+234 803 500 1111",
    description:
      "Beauty supply store with wigs, perfumes, skincare routines, and makeup for daily and event looks.",
    productProfile: "beauty",
  },
  {
    slug: "ojota-meds",
    store_name: "Ojota Meds & Wellness",
    category: "Pharmacy",
    area: "Ojota",
    address: "12 Ojota Bus Stop, Ikorodu Road, Lagos",
    latitude: 6.5856,
    longitude: 3.3792,
    phone_number: "+234 803 500 1112",
    description:
      "Accessible Ojota pharmacy for OTC relief, immunity support, and trusted personal care products.",
    productProfile: "pharmacy",
  },
  {
    slug: "alimosho-grocery",
    store_name: "Alimosho Daily Grocery",
    category: "Grocery",
    area: "Alimosho",
    address: "21 Egbeda-Idimu Road, Alimosho, Lagos",
    latitude: 6.6095,
    longitude: 3.2954,
    phone_number: "+234 803 500 1113",
    description:
      "Community-centered grocery in Alimosho with affordable staples, snacks, and cleaning products.",
    productProfile: "grocery",
  },
  {
    slug: "mushin-canteen",
    store_name: "Mushin Canteen Express",
    category: "Restaurant",
    area: "Mushin",
    address: "66 Agege Motor Road, Mushin, Lagos",
    latitude: 6.5336,
    longitude: 3.3507,
    phone_number: "+234 803 500 1114",
    description:
      "Busy Mushin kitchen with jollof combos, snacks, and drinks tailored for lunch-hour rush.",
    productProfile: "food",
  },
  {
    slug: "sangotedo-home",
    store_name: "Sangotedo Living Store",
    category: "Home",
    area: "Sangotedo",
    address: "5 Monastery Road, Sangotedo, Lagos",
    latitude: 6.4617,
    longitude: 3.5428,
    phone_number: "+234 803 500 1115",
    description:
      "Home and kitchen essentials in Sangotedo with value packs for new apartments and family homes.",
    productProfile: "home",
  },
  {
    slug: "lekki-beauty",
    store_name: "Lekki Glam Studio",
    category: "Beauty",
    area: "Lekki",
    address: "17 Fola Osibo Road, Lekki, Lagos",
    latitude: 6.4315,
    longitude: 3.4565,
    phone_number: "+234 803 500 1116",
    description:
      "Modern Lekki beauty store for premium fragrances, skincare kits, and event-ready makeup picks.",
    productProfile: "beauty",
  },
  {
    slug: "yaba-tailor",
    store_name: "Yaba Urban Threads",
    category: "Fashion",
    area: "Yaba",
    address: "73 Commercial Avenue, Sabo Yaba, Lagos",
    latitude: 6.5152,
    longitude: 3.3738,
    phone_number: "+234 803 500 1117",
    description:
      "Yaba fashion floor with campus-casual fits, sneakers, office shirts, and accessories.",
    productProfile: "fashion",
  },
  {
    slug: "vi-techhouse",
    store_name: "VI Tech House",
    category: "Electronics",
    area: "Victoria Island",
    address: "22 Akin Adesola Street, Victoria Island, Lagos",
    latitude: 6.4311,
    longitude: 3.4246,
    phone_number: "+234 803 500 1118",
    description:
      "Island tech outlet for flagship phones, charging accessories, and mobile productivity gadgets.",
    productProfile: "electronics",
  },
  {
    slug: "ikeja-healthplus",
    store_name: "Ikeja HealthPlus Pharmacy",
    category: "Pharmacy",
    area: "Ikeja",
    address: "31 Toyin Street, Ikeja, Lagos",
    latitude: 6.5969,
    longitude: 3.3432,
    phone_number: "+234 803 500 1119",
    description:
      "Ikeja pharmacy with family medication support, wellness supplements, and first aid products.",
    productProfile: "pharmacy",
  },
  {
    slug: "surulere-bistro",
    store_name: "Surulere Bistro Spot",
    category: "Restaurant",
    area: "Surulere",
    address: "41 Bode Thomas Street, Surulere, Lagos",
    latitude: 6.5088,
    longitude: 3.3529,
    phone_number: "+234 803 500 1120",
    description:
      "Neighborhood bistro in Surulere serving wraps, rice bowls, pastries, and chilled beverages.",
    productProfile: "food",
  },
];

const PRODUCT_TEMPLATES = {
  beauty: [
    ["Brazilian Bone Straight Wig 24in", "Beauty Hair", 165000, 8, ["wig", "human-hair", "premium"]],
    ["Frontal Wig Install Gel", "Hair Care", 6500, 40, ["styling", "wig-care"]],
    ["Shea Glow Body Lotion 500ml", "Skin Care", 9200, 35, ["lotion", "moisturizer"]],
    ["Vitamin C Brightening Serum", "Skin Care", 12800, 22, ["serum", "brightening"]],
    ["Matte Finish Foundation", "Makeup", 7800, 28, ["foundation", "face"]],
    ["Waterproof Eyeliner Pen", "Makeup", 4200, 30, ["eyeliner", "makeup"]],
    ["Signature Oud Perfume 100ml", "Fragrance", 24500, 14, ["perfume", "oud"]],
    ["Vanilla Bloom Body Mist", "Fragrance", 6900, 26, ["body-mist", "fragrance"]],
    ["Edge Control Wax", "Hair Care", 3800, 45, ["edge-control", "hair"]],
    ["Heat Protect Spray 250ml", "Hair Care", 5600, 30, ["heat-protect", "hair"]],
    ["Hydrating Face Cleanser", "Skin Care", 7300, 25, ["cleanser", "face"]],
    ["Aloe Vera Face Toner", "Skin Care", 6200, 24, ["toner", "skincare"]],
    ["Nude Lip Gloss Set", "Makeup", 5400, 32, ["lip-gloss", "makeup"]],
    ["Pro Makeup Brush Kit", "Makeup", 11800, 16, ["brushes", "makeup-tools"]],
    ["Lash Extension Kit", "Beauty Tools", 9800, 18, ["lashes", "beauty-tools"]],
    ["Nail Gel Polish Set", "Nail Care", 8600, 20, ["nails", "gel-polish"]],
    ["Cuticle Oil Pen", "Nail Care", 3200, 34, ["nails", "care"]],
    ["Body Scrub Coffee Blend", "Skin Care", 7600, 20, ["scrub", "body-care"]],
    ["Rose Water Face Mist", "Skin Care", 4900, 27, ["face-mist", "hydration"]],
    ["Satin Hair Bonnet", "Hair Accessories", 3500, 40, ["bonnet", "sleep-care"]],
  ],
  electronics: [
    ["Samsung Galaxy A55 128GB", "Smartphones", 465000, 9, ["phone", "android", "5g"]],
    ["iPhone 13 128GB", "Smartphones", 875000, 6, ["iphone", "ios", "smartphone"]],
    ["Oraimo 20000mAh Power Bank", "Power", 28500, 30, ["power-bank", "charging"]],
    ["Anker USB-C Fast Charger 30W", "Chargers", 23000, 24, ["charger", "usb-c"]],
    ["Type-C Cable 1m Braided", "Cables", 4500, 55, ["cable", "usb-c"]],
    ["Lightning Cable 1m", "Cables", 5800, 46, ["cable", "iphone"]],
    ["JBL Tune 510BT Headphones", "Audio", 52000, 14, ["headphones", "bluetooth"]],
    ["Wireless Earbuds ENC", "Audio", 33000, 20, ["earbuds", "bluetooth"]],
    ["Bluetooth Speaker Mini", "Audio", 26000, 18, ["speaker", "portable"]],
    ["HP 15 Laptop 8GB/512GB", "Computers", 595000, 5, ["laptop", "hp"]],
    ["Logitech Wireless Mouse", "Accessories", 17000, 26, ["mouse", "wireless"]],
    ["Laptop Cooling Pad", "Accessories", 21000, 16, ["laptop", "cooling"]],
    ["64GB USB Flash Drive", "Storage", 9800, 34, ["flash", "storage"]],
    ["1TB External HDD", "Storage", 78000, 11, ["hard-drive", "backup"]],
    ["Smart Watch Series 8", "Wearables", 68000, 13, ["smartwatch", "fitness"]],
    ["Ring Light 14 inch", "Creator Gear", 31500, 12, ["ring-light", "content"]],
    ["Phone Tripod Stand", "Creator Gear", 12500, 22, ["tripod", "phone"]],
    ["Surge Protector 6 Socket", "Power", 14500, 28, ["surge", "extension"]],
    ["Bluetooth Keyboard", "Accessories", 29500, 15, ["keyboard", "wireless"]],
    ["Webcam 1080p", "Accessories", 36500, 12, ["webcam", "video"]],
  ],
  fashion: [
    ["Men's White Sneaker", "Footwear", 42000, 18, ["sneakers", "men"]],
    ["Women's Chunky Sneaker", "Footwear", 46000, 16, ["sneakers", "women"]],
    ["Slim Fit Cotton Shirt", "Men Wear", 18500, 30, ["shirt", "office"]],
    ["Linen Short Sleeve Shirt", "Men Wear", 17200, 28, ["linen", "casual"]],
    ["Women's Palazzo Trouser", "Women Wear", 21000, 20, ["trouser", "women"]],
    ["Pleated Midi Dress", "Women Wear", 29500, 15, ["dress", "midi"]],
    ["Denim Jacket", "Outerwear", 34000, 14, ["jacket", "denim"]],
    ["Unisex Hoodie", "Outerwear", 26500, 24, ["hoodie", "streetwear"]],
    ["Leather Crossbody Bag", "Bags", 32000, 17, ["bag", "crossbody"]],
    ["Office Tote Bag", "Bags", 28500, 19, ["tote", "work"]],
    ["Stainless Wrist Watch", "Accessories", 54000, 10, ["watch", "accessory"]],
    ["Minimalist Wrist Watch", "Accessories", 48500, 12, ["watch", "casual"]],
    ["Ankara Kimono", "Women Wear", 22500, 16, ["ankara", "kimono"]],
    ["Black Formal Trouser", "Men Wear", 20500, 21, ["formal", "men"]],
    ["Graphic Tee", "Casual", 11200, 35, ["tee", "casual"]],
    ["Ribbed Tank Top", "Women Wear", 9200, 30, ["tank", "women"]],
    ["Canvas Slip-On", "Footwear", 15800, 26, ["canvas", "shoes"]],
    ["Leather Belt", "Accessories", 9800, 34, ["belt", "leather"]],
    ["Silk Head Scarf", "Accessories", 7600, 32, ["scarf", "hair"]],
    ["Travel Weekender Bag", "Bags", 41500, 11, ["travel", "bag"]],
  ],
  food: [
    ["Smoky Jollof Rice Bowl", "Main Meals", 4200, 40, ["jollof", "rice"]],
    ["Ofada Rice & Sauce", "Main Meals", 5600, 25, ["ofada", "local"]],
    ["Chicken Shawarma", "Fast Food", 4500, 38, ["shawarma", "wrap"]],
    ["Beef Shawarma", "Fast Food", 4800, 34, ["shawarma", "beef"]],
    ["Pepperoni Pizza 10 inch", "Pizza", 9800, 18, ["pizza", "pepperoni"]],
    ["Chicken Suya Pizza 10 inch", "Pizza", 10500, 16, ["pizza", "suya"]],
    ["Small Chops Pack", "Snacks", 6500, 22, ["small-chops", "party"]],
    ["Asun Tray", "Grills", 7200, 20, ["asun", "grill"]],
    ["Grilled Chicken Quarter", "Grills", 4800, 25, ["grill", "chicken"]],
    ["Turkey Pepper Soup", "Soups", 5300, 19, ["pepper-soup", "turkey"]],
    ["Moi Moi Wrap", "Sides", 1800, 45, ["moi-moi", "protein"]],
    ["Plantain Chips", "Snacks", 2200, 50, ["chips", "plantain"]],
    ["Puff Puff 10 pcs", "Snacks", 2000, 42, ["puff-puff", "snack"]],
    ["Bottled Chapman", "Drinks", 2500, 36, ["chapman", "drink"]],
    ["Zobo 50cl", "Drinks", 1200, 44, ["zobo", "drink"]],
    ["Fresh Orange Juice", "Drinks", 2600, 28, ["juice", "fresh"]],
    ["Basmati Fried Rice", "Main Meals", 4700, 26, ["fried-rice", "meal"]],
    ["Efo Riro + Swallow Combo", "Main Meals", 6200, 18, ["efo-riro", "swallow"]],
    ["Spaghetti Bolognese", "Main Meals", 4300, 23, ["pasta", "bolognese"]],
    ["Chicken Burger", "Fast Food", 5100, 21, ["burger", "chicken"]],
  ],
  grocery: [
    ["Mama Gold Rice 5kg", "Grains", 11900, 26, ["rice", "staple"]],
    ["Caprice Spaghetti 500g", "Pasta", 1900, 60, ["spaghetti", "pasta"]],
    ["Indomie Super Pack", "Noodles", 1900, 72, ["noodles", "quick-meal"]],
    ["Peak Milk 400g", "Dairy", 4200, 40, ["milk", "dairy"]],
    ["Golden Morn 900g", "Cereals", 5100, 29, ["cereal", "breakfast"]],
    ["Loaf Bread Family Size", "Bakery", 1800, 35, ["bread", "bakery"]],
    ["Eggs Crate (30 pcs)", "Dairy", 6300, 24, ["eggs", "protein"]],
    ["Soya Oil 1L", "Cooking Oil", 4200, 38, ["oil", "cooking"]],
    ["Tomato Paste Sachet 70g", "Cooking", 250, 180, ["tomato", "stew"]],
    ["Kings Vegetable Oil 2L", "Cooking Oil", 7800, 22, ["oil", "vegetable"]],
    ["Sugar 1kg", "Baking", 1900, 55, ["sugar", "baking"]],
    ["Power Detergent 1kg", "Household", 2500, 44, ["detergent", "laundry"]],
    ["Hypo Bleach 1L", "Household", 1400, 47, ["bleach", "cleaning"]],
    ["Toilet Tissue 4 Roll", "Household", 2100, 50, ["tissue", "home"]],
    ["Corn Flakes 500g", "Cereals", 3900, 31, ["cornflakes", "breakfast"]],
    ["Milo Refill 500g", "Beverage", 4300, 33, ["milo", "cocoa"]],
    ["Bottled Water 75cl", "Beverage", 350, 220, ["water", "hydration"]],
    ["Groundnut 500g", "Snacks", 2200, 28, ["groundnut", "snack"]],
    ["Plantain Flour 1kg", "Flour", 3900, 20, ["flour", "swallow"]],
    ["Semovita 1kg", "Flour", 2400, 36, ["semovita", "swallow"]],
  ],
  home: [
    ["Non-Stick Frying Pan 28cm", "Cookware", 24500, 15, ["cookware", "kitchen"]],
    ["Stainless Pot Set (3pcs)", "Cookware", 52000, 10, ["pot", "kitchen"]],
    ["Chef Knife Set", "Kitchen Tools", 19800, 16, ["knife", "kitchen"]],
    ["Ceramic Dinner Set", "Dining", 36000, 12, ["dinner-set", "table"]],
    ["Bedsheet Set Queen Size", "Bedroom", 28500, 18, ["bedsheet", "bedroom"]],
    ["Throw Pillow Pair", "Decor", 12500, 20, ["pillows", "decor"]],
    ["LED Bedside Lamp", "Lighting", 14500, 22, ["lamp", "lighting"]],
    ["Standing Floor Lamp", "Lighting", 38500, 9, ["lamp", "living-room"]],
    ["Laundry Basket 60L", "Storage", 9200, 26, ["laundry", "storage"]],
    ["Plastic Drawer Organizer", "Storage", 17400, 14, ["organizer", "storage"]],
    ["Wall Shelf Set", "Furniture", 25500, 11, ["shelf", "wall"]],
    ["Doormat Heavy Duty", "Home Care", 6800, 28, ["doormat", "entryway"]],
    ["Bathroom Shower Caddy", "Bathroom", 8900, 25, ["bathroom", "organizer"]],
    ["Microfiber Towel Set", "Bathroom", 11200, 23, ["towels", "bathroom"]],
    ["Mop & Bucket Combo", "Cleaning", 23500, 13, ["mop", "cleaning"]],
    ["Window Curtain Pair", "Decor", 26800, 17, ["curtain", "decor"]],
    ["Table Runner Set", "Dining", 7400, 19, ["table", "dining"]],
    ["Airtight Food Containers", "Kitchen Storage", 13200, 27, ["containers", "kitchen"]],
    ["Kitchen Bin 25L", "Home Care", 8200, 30, ["bin", "kitchen"]],
    ["Scented Candle Trio", "Decor", 9800, 24, ["candle", "home-fragrance"]],
  ],
  pharmacy: [
    ["Paracetamol 500mg (100 tabs)", "Pain Relief", 2800, 60, ["pain-relief", "otc"]],
    ["Ibuprofen 400mg", "Pain Relief", 3600, 42, ["ibuprofen", "anti-inflammatory"]],
    ["ORS Sachet", "Hydration", 900, 80, ["ors", "rehydration"]],
    ["Vitamin C 1000mg", "Vitamins", 5400, 35, ["vitamin-c", "immunity"]],
    ["Multivitamin Capsules", "Vitamins", 7600, 26, ["multivitamin", "supplement"]],
    ["Blood Pressure Monitor", "Devices", 48500, 8, ["bp-monitor", "health-device"]],
    ["Digital Thermometer", "Devices", 6200, 30, ["thermometer", "health-device"]],
    ["Hand Sanitizer 500ml", "Hygiene", 2200, 55, ["sanitizer", "hygiene"]],
    ["Surgical Face Mask (50pcs)", "Hygiene", 4800, 45, ["mask", "protection"]],
    ["First Aid Box Mini", "First Aid", 13500, 15, ["first-aid", "emergency"]],
    ["Antiseptic Solution 500ml", "First Aid", 2900, 38, ["antiseptic", "wound-care"]],
    ["Hydrogen Peroxide 200ml", "First Aid", 1800, 40, ["peroxide", "disinfectant"]],
    ["Cough Syrup 100ml", "Cold & Flu", 4200, 32, ["cough", "flu"]],
    ["Nasal Spray", "Cold & Flu", 3500, 28, ["nasal", "allergy"]],
    ["Adult Toothpaste 140g", "Oral Care", 1900, 65, ["toothpaste", "oral-care"]],
    ["Soft Bristle Toothbrush", "Oral Care", 900, 90, ["toothbrush", "oral-care"]],
    ["Sunscreen SPF 50", "Skin Care", 9800, 22, ["sunscreen", "skin"]],
    ["Acne Treatment Gel", "Skin Care", 7600, 20, ["acne", "skin"]],
    ["Cotton Wool 200g", "First Aid", 1700, 50, ["cotton-wool", "clinic"]],
    ["Glucose Powder 400g", "Energy", 2400, 44, ["glucose", "energy"]],
  ],
};

function imageFor(profile, index) {
  const list = IMAGE_POOLS[profile] || IMAGE_POOLS.grocery;
  return list[index % list.length];
}

function buildProducts(profile) {
  const template = PRODUCT_TEMPLATES[profile];
  if (!Array.isArray(template) || template.length !== 20) {
    throw new Error(`Profile ${profile} must define exactly 20 products.`);
  }

  return template.map((row, index) => ({
    product_name: row[0],
    category: row[1],
    description: `Fresh stock in Lagos. ${row[0]} available for quick pickup and dispatch.`,
    image_url: imageFor(profile, index),
    in_stock: Number(row[3]) > 0,
    price: Number(row[2]),
    stock_quantity: Number(row[3]),
    tags: row[4],
    variant_name: "Default",
  }));
}

function buildOwnerEmail(store) {
  return `${store.slug}@lagos.neara.test`;
}

function buildOwnerName(store) {
  return `${store.store_name} Owner`;
}

function subscriptionExpiryIso() {
  const now = new Date();
  now.setMonth(now.getMonth() + FUTURE_MONTHS);
  return now.toISOString();
}

async function ensureOwnerUser(client, store) {
  const email = buildOwnerEmail(store);
  const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, PASSWORD_HASH_ROUNDS);
  const existing = await client.query(
    `SELECT id, is_admin FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
    [email],
  );

  if (existing.rows[0]) {
    if (existing.rows[0].is_admin) {
      throw new Error(`Refusing to modify admin user for ${email}`);
    }

    const updated = await client.query(
      `
      UPDATE users
      SET
        name = $2,
        phone_number = $3,
        password_hash = $4,
        premium_status = TRUE,
        roles = ARRAY['user','pro','store_owner']::TEXT[]
      WHERE id = $1
      RETURNING id
      `,
      [
        existing.rows[0].id,
        buildOwnerName(store),
        store.phone_number,
        passwordHash,
      ],
    );

    return { id: updated.rows[0].id, created: false };
  }

  const inserted = await client.query(
    `
    INSERT INTO users (name, email, password_hash, phone_number, premium_status, roles)
    VALUES ($1, $2, $3, $4, TRUE, ARRAY['user','pro','store_owner']::TEXT[])
    RETURNING id
    `,
    [buildOwnerName(store), email, passwordHash, store.phone_number],
  );

  return { id: inserted.rows[0].id, created: true };
}

async function ensureStore(client, store, ownerId) {
  const existing = await client.query(
    `SELECT id FROM stores WHERE LOWER(store_name) = LOWER($1) LIMIT 1`,
    [store.store_name],
  );

  const commonValues = [
    ownerId,
    store.category,
    store.address,
    "Lagos",
    "Nigeria",
    Number(store.latitude),
    Number(store.longitude),
    store.phone_number,
    imageFor(store.productProfile, 0),
    JSON.stringify([imageFor(store.productProfile, 0), imageFor(store.productProfile, 1)]),
    `${store.description} [Neara Lagos Seed]`,
    subscriptionExpiryIso(),
  ];

  if (existing.rows[0]) {
    const updated = await client.query(
      `
      UPDATE stores
      SET
        owner_id = $2,
        category = $3,
        address = $4,
        state = $5,
        country = $6,
        latitude = $7,
        longitude = $8,
        phone_number = $9,
        image_url = $10,
        header_images = $11::jsonb,
        description = $12,
        verified = TRUE,
        is_suspended = FALSE,
        delivery_available = TRUE,
        subscription_tier = 1,
        subscription_status = 'active',
        subscription_expires_at = $13::timestamptz
      WHERE id = $1
      RETURNING id
      `,
      [existing.rows[0].id, ...commonValues],
    );

    return { id: updated.rows[0].id, created: false };
  }

  const inserted = await client.query(
    `
    INSERT INTO stores (
      owner_id,
      store_name,
      category,
      address,
      state,
      country,
      latitude,
      longitude,
      phone_number,
      image_url,
      header_images,
      description,
      verified,
      is_suspended,
      delivery_available,
      subscription_tier,
      subscription_status,
      subscription_expires_at
    )
    VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9,
      $10, $11::jsonb, $12,
      TRUE, FALSE, TRUE, 1, 'active', $13::timestamptz
    )
    RETURNING id
    `,
    [ownerId, store.store_name, ...commonValues.slice(1)],
  );

  return { id: inserted.rows[0].id, created: true };
}

async function ensureProduct(client, storeId, product) {
  const existing = await client.query(
    `
    SELECT id
    FROM products
    WHERE store_id = $1 AND LOWER(product_name) = LOWER($2)
    LIMIT 1
    `,
    [storeId, product.product_name],
  );

  if (existing.rows[0]) {
    const updated = await client.query(
      `
      UPDATE products
      SET
        category = $2,
        description = $3,
        image_url = $4,
        tags = $5,
        updated_at = NOW()
      WHERE id = $1
      RETURNING id
      `,
      [
        existing.rows[0].id,
        product.category,
        product.description,
        product.image_url,
        product.tags,
      ],
    );

    return { id: updated.rows[0].id, created: false };
  }

  const inserted = await client.query(
    `
    INSERT INTO products (store_id, product_name, category, description, image_url, tags)
    VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING id
    `,
    [
      storeId,
      product.product_name,
      product.category,
      product.description,
      product.image_url,
      product.tags,
    ],
  );

  return { id: inserted.rows[0].id, created: true };
}

async function ensureVariant(client, productId, product) {
  const existing = await client.query(
    `
    SELECT id
    FROM product_variants
    WHERE product_id = $1
      AND COALESCE(LOWER(variant_name), '') = COALESCE(LOWER($2), '')
    LIMIT 1
    `,
    [productId, product.variant_name],
  );

  if (existing.rows[0]) {
    await client.query(
      `
      UPDATE product_variants
      SET
        price = $2,
        unit_count = 1,
        stock_quantity = $3,
        in_stock = $4
      WHERE id = $1
      `,
      [
        existing.rows[0].id,
        product.price,
        product.stock_quantity,
        product.in_stock,
      ],
    );
    return { created: false };
  }

  await client.query(
    `
    INSERT INTO product_variants (product_id, variant_name, price, unit_count, stock_quantity, in_stock)
    VALUES ($1, $2, $3, 1, $4, $5)
    `,
    [
      productId,
      product.variant_name,
      product.price,
      product.stock_quantity,
      product.in_stock,
    ],
  );

  return { created: true };
}

async function verifySeedCounts(client, storeNames) {
  const storesCount = await client.query(
    `SELECT COUNT(*)::int AS count FROM stores WHERE store_name = ANY($1::text[])`,
    [storeNames],
  );

  const productsCount = await client.query(
    `
    SELECT COUNT(*)::int AS count
    FROM products p
    JOIN stores s ON s.id = p.store_id
    WHERE s.store_name = ANY($1::text[])
    `,
    [storeNames],
  );

  const mapEligibleCount = await client.query(
    `
    SELECT COUNT(*)::int AS count
    FROM stores
    WHERE store_name = ANY($1::text[])
      AND is_suspended = FALSE
      AND latitude IS NOT NULL
      AND longitude IS NOT NULL
      AND subscription_status = 'active'
      AND subscription_expires_at > NOW()
    `,
    [storeNames],
  );

  const variantsCount = await client.query(
    `
    SELECT COUNT(*)::int AS count
    FROM product_variants pv
    JOIN products p ON p.id = pv.product_id
    JOIN stores s ON s.id = p.store_id
    WHERE s.store_name = ANY($1::text[])
    `,
    [storeNames],
  );

  return {
    mapEligible: mapEligibleCount.rows[0].count,
    products: productsCount.rows[0].count,
    stores: storesCount.rows[0].count,
    variants: variantsCount.rows[0].count,
  };
}

async function seedLagosMarketplace() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required.");
  }

  if (/supabase/i.test(process.env.DATABASE_URL)) {
    throw new Error("Refusing to run: DATABASE_URL appears to target Supabase.");
  }

  await ensureSchema();

  const client = await pool.connect();

  const summary = {
    ownerUsersCreated: 0,
    ownerUsersUpdated: 0,
    productsCreated: 0,
    productsUpdated: 0,
    storesCreated: 0,
    storesUpdated: 0,
    variantsCreated: 0,
    variantsUpdated: 0,
  };

  try {
    await client.query("BEGIN");

    for (const store of STORES) {
      const owner = await ensureOwnerUser(client, store);
      if (owner.created) {
        summary.ownerUsersCreated += 1;
      } else {
        summary.ownerUsersUpdated += 1;
      }

      const seededStore = await ensureStore(client, store, owner.id);
      if (seededStore.created) {
        summary.storesCreated += 1;
      } else {
        summary.storesUpdated += 1;
      }

      const products = buildProducts(store.productProfile);
      for (const product of products) {
        const seededProduct = await ensureProduct(client, seededStore.id, product);
        if (seededProduct.created) {
          summary.productsCreated += 1;
        } else {
          summary.productsUpdated += 1;
        }

        const seededVariant = await ensureVariant(client, seededProduct.id, product);
        if (seededVariant.created) {
          summary.variantsCreated += 1;
        } else {
          summary.variantsUpdated += 1;
        }
      }
    }

    const storeNames = STORES.map((item) => item.store_name);
    const verification = await verifySeedCounts(client, storeNames);

    await client.query("COMMIT");

    console.log("[seed:lagos] done", {
      ...summary,
      verification,
      targetProducts: 400,
      targetStores: 20,
    });

    if (verification.stores !== 20 || verification.products !== 400) {
      console.warn("[seed:lagos] warning: expected scope counts not met", verification);
    }
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  seedLagosMarketplace()
    .then(() => {
      process.exit(0);
    })
    .catch((error) => {
      console.error("[seed:lagos] failed", {
        message: error?.message || String(error),
        stack: error?.stack,
      });
      process.exit(1);
    });
}

module.exports = {
  seedLagosMarketplace,
};
