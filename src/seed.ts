import dns from "node:dns";
import { randomBytes, scrypt } from "node:crypto";
import { ObjectId } from "mongodb";
import { closeDb, connectDb, getCollections, getDb } from "./config/db.js";
import type {
  BookingDoc,
  BookingStatus,
  EmbeddedMenuItem,
  MenuCourse,
  PackageDoc,
  PaymentDoc,
  UserRole,
} from "./types/models.js";
import { slugify } from "./utils/ids.js";

// Some local networks block SRV lookups; cloud runtimes resolve them natively.
if (process.env.SEED_USE_PUBLIC_DNS !== "false") {
  dns.setServers(["8.8.8.8", "1.1.1.1"]);
}

/** BetterAuth-compatible scrypt hash (salt:key, NFKC-normalized password). */
function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  return new Promise((resolve, reject) => {
    scrypt(
      password.normalize("NFKC"),
      salt,
      64,
      { N: 16384, r: 16, p: 1, maxmem: 128 * 16384 * 16 * 2 },
      (err, key) => (err ? reject(err) : resolve(`${salt}:${key.toString("hex")}`))
    );
  });
}

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || "admin@caterpro.demo";
const SHARED_PASSWORD = process.env.SEED_DEMO_PASSWORD || randomBytes(6).toString("hex") + "Aa1!";
const ADMIN_PASSWORD =
  process.env.SEED_ADMIN_PASSWORD || randomBytes(6).toString("hex") + "Aa1!";

const IMG = (id: string) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1200&q=80`;

const daysFromNow = (days: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d;
};
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

interface UserSeed {
  key: string;
  name: string;
  email: string;
  role: UserRole;
  password: string;
  phone: string;
  businessName?: string;
  businessDescription?: string;
  businessAddress?: string;
}

const USERS: UserSeed[] = [
  {
    key: "admin",
    name: "CaterPro Admin",
    email: ADMIN_EMAIL,
    role: "admin",
    password: ADMIN_PASSWORD,
    phone: "+8801711000001",
  },
  {
    key: "mgrSaffron",
    name: "Rahim Chowdhury",
    email: "saffron@caterpro.demo",
    role: "manager",
    password: SHARED_PASSWORD,
    phone: "+8801711000011",
    businessName: "Saffron Table Catering",
    businessDescription:
      "Heritage Dhaka banquets and grand wedding feasts, serving 100–1500 guests since 2012.",
    businessAddress: "House 12, Road 8, Banani, Dhaka",
  },
  {
    key: "mgrGreen",
    name: "Nusrat Jahan",
    email: "greenleaf@caterpro.demo",
    role: "manager",
    password: SHARED_PASSWORD,
    phone: "+8801711000012",
    businessName: "Green Leaf Events",
    businessDescription:
      "Modern corporate buffets, healthy menus, and vegetarian-friendly conference catering.",
    businessAddress: "Level 4, Gulshan Avenue, Dhaka",
  },
  {
    key: "mgrEmber",
    name: "Tanvir Ahmed",
    email: "ember@caterpro.demo",
    role: "manager",
    password: SHARED_PASSWORD,
    phone: "+8801711000013",
    businessName: "Ember & Oak BBQ",
    businessDescription:
      "Live charcoal grills, smoky kebabs, and outdoor party setups across Dhaka and Chattogram.",
    businessAddress: "Plot 7, Agrabad Commercial Area, Chattogram",
  },
  {
    key: "custAmina",
    name: "Amina Rahman",
    email: "amina@caterpro.demo",
    role: "customer",
    password: SHARED_PASSWORD,
    phone: "+8801811000021",
  },
  {
    key: "custKarim",
    name: "Karim Hossain",
    email: "karim@caterpro.demo",
    role: "customer",
    password: SHARED_PASSWORD,
    phone: "+8801811000022",
  },
  {
    key: "custSadia",
    name: "Sadia Islam",
    email: "sadia@caterpro.demo",
    role: "customer",
    password: SHARED_PASSWORD,
    phone: "+8801811000023",
  },
  {
    key: "custFahim",
    name: "Fahim Reza",
    email: "fahim@caterpro.demo",
    role: "customer",
    password: SHARED_PASSWORD,
    phone: "+8801811000024",
  },
];

const CATEGORIES = [
  {
    name: "Wedding Catering",
    description: "Grand multi-course banquets for weddings, holud, and receptions.",
    imageUrl: IMG("photo-1519741497674-611481863552"),
  },
  {
    name: "Corporate Catering",
    description: "Executive luncheons, conferences, and boardroom hospitality.",
    imageUrl: IMG("photo-1511578314322-379afb476865"),
  },
  {
    name: "Birthday Party Catering",
    description: "Crowd-pleasing spreads and dessert tables for birthdays of all ages.",
    imageUrl: IMG("photo-1530103862676-de8c9debad1d"),
  },
  {
    name: "Outdoor Event Catering",
    description: "Live grills, garden receptions, and open-air culinary setups.",
    imageUrl: IMG("photo-1555939594-58d7cb561ad1"),
  },
  {
    name: "Family Gathering Catering",
    description: "Warm homestyle menus for anniversaries, reunions, and iftar gatherings.",
    imageUrl: IMG("photo-1414235077428-338989a2e8c0"),
  },
];

type MenuSeed = [string, string, MenuCourse, string[], boolean];

interface PackageSeed {
  key: string;
  manager: string;
  category: string;
  title: string;
  description: string;
  image: string;
  price: number;
  min: number;
  max: number;
  eventTypes: string[];
  dietary: string[];
  menu: MenuSeed[];
}

const PACKAGES: PackageSeed[] = [
  {
    key: "royal",
    manager: "mgrSaffron",
    category: "Wedding Catering",
    title: "Royal Heritage Wedding Banquet",
    description:
      "Old Dhaka kacchi biryani, slow-braised beef rezala, shahi roast, and a live jali kebab station tailored for grand receptions.",
    image: IMG("photo-1555244162-803834f70033"),
    price: 1450,
    min: 100,
    max: 1500,
    eventTypes: ["wedding", "reception", "anniversary"],
    dietary: ["halal"],
    menu: [
      ["Shahi Jali Kebab & Mint Chutney", "Hand-minced spiced beef patties with fresh herb dip.", "starter", ["halal"], true],
      ["Old Dhaka Mutton Kacchi Biryani", "Saffron basmati layered with marinated mutton and potatoes.", "main", ["halal"], true],
      ["Beef Rezala", "Slow-braised beef in a creamy white yoghurt gravy.", "main", ["halal"], false],
      ["Borhani Cooler", "Traditional spiced mint yoghurt drink.", "beverage", ["halal"], false],
      ["Shahi Zafrani Firni", "Chilled rice pudding topped with pistachios.", "dessert", ["halal", "vegetarian"], false],
    ],
  },
  {
    key: "holud",
    manager: "mgrSaffron",
    category: "Wedding Catering",
    title: "Holud Evening Street-Food Feast",
    description:
      "Vibrant fuchka, chotpoti, and pitha stations with a festive yellow-themed dessert table for holud celebrations.",
    image: IMG("photo-1565299585323-38d6b0865b47"),
    price: 780,
    min: 60,
    max: 600,
    eventTypes: ["wedding", "holud", "engagement"],
    dietary: ["halal", "vegetarian"],
    menu: [
      ["Live Fuchka Station", "Crisp shells with tamarind water and spiced chickpeas.", "starter", ["vegetarian", "halal"], true],
      ["Chotpoti & Egg Bites", "Tangy yellow-pea mash with egg and onion.", "side", ["halal"], false],
      ["Chicken Roast with Polao", "Mild golden roast chicken with fragrant polao.", "main", ["halal"], true],
      ["Seasonal Pitha Platter", "Bhapa, patishapta, and puli pitha.", "dessert", ["vegetarian", "halal"], false],
    ],
  },
  {
    key: "summit",
    manager: "mgrGreen",
    category: "Corporate Catering",
    title: "Executive Summit Buffet",
    description:
      "Balanced Mediterranean and continental buffet designed for conferences, workshops, and corporate town halls.",
    image: IMG("photo-1555939594-58d7cb561ad1"),
    price: 950,
    min: 30,
    max: 500,
    eventTypes: ["corporate", "conference", "seminar"],
    dietary: ["halal", "vegetarian"],
    menu: [
      ["Roasted Mezze & Herb Hummus", "Warm pita, olive tapenade, and roasted chickpeas.", "starter", ["vegan", "halal"], false],
      ["Herb-Crusted Grilled Chicken & Wild Rice", "Served with seasonal greens and garlic jus.", "main", ["halal", "gluten-free"], true],
      ["Mushroom Penne Alfredo", "Creamy parmesan sauce with sautéed mushrooms.", "main", ["vegetarian"], false],
      ["Iced Mint Lemonade", "Freshly pressed citrus cooler.", "beverage", ["vegan", "gluten-free"], false],
    ],
  },
  {
    key: "boardroom",
    manager: "mgrGreen",
    category: "Corporate Catering",
    title: "Boardroom Working Lunch Boxes",
    description:
      "Individually packed premium lunch boxes with a protein, grain, salad, and dessert—punctual delivery for meetings.",
    image: IMG("photo-1540189549336-e6e99c3679fe"),
    price: 620,
    min: 10,
    max: 200,
    eventTypes: ["corporate", "meeting", "training"],
    dietary: ["halal", "gluten-free"],
    menu: [
      ["Lemon Herb Chicken Box", "Grilled chicken, quinoa, and roasted vegetables.", "main", ["halal", "gluten-free"], true],
      ["Garden Quinoa Salad", "Cucumber, cherry tomato, and basil vinaigrette.", "side", ["vegan", "gluten-free"], false],
      ["Fresh Fruit Cup", "Seasonal cut fruit.", "dessert", ["vegan", "gluten-free"], false],
    ],
  },
  {
    key: "birthday",
    manager: "mgrEmber",
    category: "Birthday Party Catering",
    title: "Birthday Bash Party Platters",
    description:
      "Kid-and-adult friendly platters: mini burgers, loaded fries, chicken tenders, and a build-your-own sundae bar.",
    image: IMG("photo-1530103862676-de8c9debad1d"),
    price: 480,
    min: 20,
    max: 200,
    eventTypes: ["birthday", "party", "family"],
    dietary: ["halal"],
    menu: [
      ["Mini Beef Sliders", "Brioche buns with cheddar and house sauce.", "starter", ["halal"], true],
      ["Crispy Chicken Tenders", "Served with honey-mustard dip.", "main", ["halal"], false],
      ["Loaded Masala Fries", "Crispy fries with herbs and cheese.", "side", ["vegetarian"], false],
      ["Build-Your-Own Sundae Bar", "Vanilla scoops with sprinkles and sauces.", "dessert", ["vegetarian"], true],
    ],
  },
  {
    key: "garden",
    manager: "mgrEmber",
    category: "Birthday Party Catering",
    title: "Garden Soirée Plated Dinner",
    description:
      "Intimate chef-curated plated dining ideal for milestone birthdays, engagements, and rooftop dinners.",
    image: IMG("photo-1519225421980-715cb0215aed"),
    price: 1200,
    min: 15,
    max: 120,
    eventTypes: ["birthday", "anniversary", "private-dinner"],
    dietary: ["halal", "gluten-free"],
    menu: [
      ["Crispy Lotus Stem & Honey Chili Glaze", "Crunchy appetizer with toasted sesame.", "starter", ["vegetarian"], true],
      ["Pan-Seared Salmon & Lemon Butter", "With truffle mashed potatoes.", "main", ["halal", "gluten-free"], true],
      ["Dark Chocolate Ganache Tart", "Cocoa pastry with sea salt caramel.", "dessert", ["vegetarian"], false],
    ],
  },
  {
    key: "bbq",
    manager: "mgrEmber",
    category: "Outdoor Event Catering",
    title: "Live Charcoal BBQ Lounge",
    description:
      "Interactive charcoal grills with kebabs, seekh, grilled prawns, and smoky sides for garden and rooftop events.",
    image: IMG("photo-1529193591184-b1d58069ecdd"),
    price: 1100,
    min: 40,
    max: 400,
    eventTypes: ["outdoor", "corporate", "birthday"],
    dietary: ["halal"],
    menu: [
      ["Beef Seekh Kebab", "Charcoal-grilled spiced minced beef skewers.", "starter", ["halal"], true],
      ["Tandoori Chicken Platter", "Yoghurt-marinated chicken with mint dip.", "main", ["halal"], true],
      ["Grilled Tiger Prawns", "Garlic-chili butter prawns.", "main", ["halal"], false],
      ["Smoked Corn on the Cob", "Charred corn with lime butter.", "side", ["vegetarian"], false],
    ],
  },
  {
    key: "rooftop",
    manager: "mgrGreen",
    category: "Outdoor Event Catering",
    title: "Rooftop Sunset Cocktail Canapés",
    description:
      "Elegant standing-reception canapés and mocktails designed for rooftop launches and evening mixers.",
    image: IMG("photo-1414235077428-338989a2e8c0"),
    price: 890,
    min: 25,
    max: 250,
    eventTypes: ["outdoor", "corporate", "launch"],
    dietary: ["halal", "vegetarian"],
    menu: [
      ["Smoked Chicken Crostini", "Toasted baguette with herb cream.", "starter", ["halal"], true],
      ["Caprese Skewers", "Mozzarella, basil, and cherry tomato.", "starter", ["vegetarian"], false],
      ["Sunset Berry Mocktail", "Mixed berry sparkling cooler.", "beverage", ["vegan"], true],
    ],
  },
  {
    key: "family",
    manager: "mgrSaffron",
    category: "Family Gathering Catering",
    title: "Homestyle Family Reunion Table",
    description:
      "Comforting Bengali home-cooking served family-style: bhuna khichuri, beef bhuna, hilsa, and mixed vegetable sides.",
    image: IMG("photo-1504674900247-0877df9cc836"),
    price: 720,
    min: 20,
    max: 300,
    eventTypes: ["family", "anniversary", "reunion"],
    dietary: ["halal"],
    menu: [
      ["Bhuna Khichuri", "Lentil-rice comfort dish with ghee.", "main", ["halal", "vegetarian"], true],
      ["Beef Bhuna", "Slow-cooked beef in rich onion masala.", "main", ["halal"], true],
      ["Mixed Vegetable Fry", "Seasonal vegetables with panch phoron.", "side", ["vegetarian", "halal"], false],
      ["Payesh", "Traditional rice pudding with cardamom.", "dessert", ["vegetarian", "halal"], false],
    ],
  },
  {
    key: "iftar",
    manager: "mgrSaffron",
    category: "Family Gathering Catering",
    title: "Ramadan Iftar Community Spread",
    description:
      "Classic iftar spread with beguni, piyaju, haleem, jilapi, and fresh juices for large community gatherings.",
    image: IMG("photo-1476224203421-9ac39bcb3327"),
    price: 560,
    min: 50,
    max: 800,
    eventTypes: ["family", "iftar", "community"],
    dietary: ["halal"],
    menu: [
      ["Beguni & Piyaju", "Crispy fritters with chutney.", "starter", ["vegetarian", "halal"], false],
      ["Beef Haleem", "Slow-cooked lentil and beef porridge.", "main", ["halal"], true],
      ["Jilapi", "Hot syrup-soaked spirals.", "dessert", ["vegetarian", "halal"], true],
      ["Fresh Lemon Sharbat", "Chilled lemon cooler.", "beverage", ["vegan", "halal"], false],
    ],
  },
];

interface BookingSeed {
  code: string;
  customer: string;
  pkg: string;
  status: BookingStatus;
  guests: number;
  dayOffset: number;
  eventType: string;
  venue: string;
  paid?: boolean;
  paidDaysAgo?: number;
  review?: { rating: number; comment: string };
}

const BOOKINGS: BookingSeed[] = [
  { code: "CAT-SEED-0001", customer: "custAmina", pkg: "royal", status: "Completed", guests: 250, dayOffset: -75, eventType: "wedding", venue: "Bashundhara Convention Hall, Dhaka", paid: true, paidDaysAgo: 68, review: { rating: 5, comment: "The kacchi was the talk of the wedding. Punctual and flawless service." } },
  { code: "CAT-SEED-0002", customer: "custKarim", pkg: "summit", status: "Completed", guests: 120, dayOffset: -52, eventType: "corporate", venue: "Gulshan Business Center, Dhaka", paid: true, paidDaysAgo: 47, review: { rating: 5, comment: "Great variety and on-time setup for our annual summit." } },
  { code: "CAT-SEED-0003", customer: "custSadia", pkg: "birthday", status: "Completed", guests: 60, dayOffset: -34, eventType: "birthday", venue: "Dhanmondi Lake Pavilion, Dhaka", paid: true, paidDaysAgo: 30, review: { rating: 4, comment: "Kids loved the sundae bar. Slightly late arrival but great food." } },
  { code: "CAT-SEED-0004", customer: "custFahim", pkg: "bbq", status: "Completed", guests: 90, dayOffset: -20, eventType: "outdoor", venue: "Purbachal Garden Resort", paid: true, paidDaysAgo: 15, review: { rating: 5, comment: "Live grill station was a showstopper. Highly recommended." } },
  { code: "CAT-SEED-0005", customer: "custAmina", pkg: "family", status: "Completed", guests: 70, dayOffset: -6, eventType: "family", venue: "Uttara Community Center, Dhaka" },
  { code: "CAT-SEED-0006", customer: "custKarim", pkg: "boardroom", status: "Completed", guests: 40, dayOffset: -3, eventType: "corporate", venue: "Motijheel Tower, Dhaka" },
  { code: "CAT-SEED-0007", customer: "custSadia", pkg: "garden", status: "In Progress", guests: 40, dayOffset: 0, eventType: "birthday", venue: "Banani Rooftop Lounge, Dhaka" },
  { code: "CAT-SEED-0008", customer: "custFahim", pkg: "holud", status: "Preparation", guests: 150, dayOffset: 4, eventType: "holud", venue: "Mirpur Party Center, Dhaka" },
  { code: "CAT-SEED-0009", customer: "custAmina", pkg: "iftar", status: "Confirmed", guests: 200, dayOffset: 12, eventType: "iftar", venue: "Mohammadpur Eidgah Ground" },
  { code: "CAT-SEED-0010", customer: "custKarim", pkg: "rooftop", status: "Confirmed", guests: 80, dayOffset: 18, eventType: "launch", venue: "Gulshan-2 Rooftop Venue" },
  { code: "CAT-SEED-0011", customer: "custSadia", pkg: "royal", status: "Pending", guests: 300, dayOffset: 35, eventType: "wedding", venue: "Army Stadium Banquet, Dhaka" },
  { code: "CAT-SEED-0012", customer: "custFahim", pkg: "summit", status: "Pending", guests: 60, dayOffset: 25, eventType: "conference", venue: "Bangabandhu Conference Hall" },
  { code: "CAT-SEED-0013", customer: "custAmina", pkg: "bbq", status: "Rejected", guests: 45, dayOffset: 10, eventType: "outdoor", venue: "Sylhet Tea Garden Resort" },
  { code: "CAT-SEED-0014", customer: "custKarim", pkg: "birthday", status: "Cancelled", guests: 30, dayOffset: 14, eventType: "birthday", venue: "Lalmatia Community Hall" },
];

async function seed() {
  await connectDb();
  const db = getDb();
  const { users, categories, packages, bookings, payments, reviews, notifications } =
    getCollections(db);
  const accounts = db.collection("account");
  const now = new Date();

  // 1) Users + BetterAuth credential accounts
  const userIds = new Map<string, ObjectId>();
  for (const u of USERS) {
    const existing = await users.findOne({ email: u.email });
    const _id = (existing?._id as ObjectId | undefined) ?? new ObjectId();
    userIds.set(u.key, _id);

    await users.updateOne(
      { _id },
      {
        $set: {
          name: u.name,
          email: u.email,
          emailVerified: true,
          role: u.role,
          status: "active",
          phone: u.phone,
          ...(u.businessName
            ? {
                businessName: u.businessName,
                businessDescription: u.businessDescription,
                businessAddress: u.businessAddress,
              }
            : {}),
          updatedAt: now,
        },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true }
    );

    const passwordHash = await hashPassword(u.password);
    const accountExists = await accounts.findOne({
      userId: _id,
      providerId: "credential",
    });
    if (accountExists) {
      await accounts.updateOne(
        { _id: accountExists._id },
        { $set: { password: passwordHash, updatedAt: now } }
      );
    } else {
      await accounts.insertOne({
        _id: new ObjectId(),
        accountId: _id.toString(),
        providerId: "credential",
        userId: _id,
        password: passwordHash,
        createdAt: now,
        updatedAt: now,
      });
    }
  }
  console.log(`Seeded ${USERS.length} users with credential accounts`);

  // 2) Categories
  const categoryIds = new Map<string, ObjectId>();
  for (const c of CATEGORIES) {
    const slug = slugify(c.name);
    await categories.updateOne(
      { slug },
      {
        $set: {
          name: c.name,
          description: c.description,
          imageUrl: c.imageUrl,
          isActive: true,
          updatedAt: now,
        },
        $setOnInsert: { slug, createdAt: now },
      },
      { upsert: true }
    );
    const doc = await categories.findOne({ slug });
    categoryIds.set(c.name, doc!._id!);
  }
  console.log(`Seeded ${CATEGORIES.length} categories`);

  // 3) Packages
  const packageDocs = new Map<string, PackageDoc & { _id: ObjectId }>();
  for (const p of PACKAGES) {
    const slug = slugify(p.title);
    const menuItems: EmbeddedMenuItem[] = p.menu.map(
      ([name, description, course, dietaryTags, isSignature]) => ({
        _id: new ObjectId().toString(),
        name,
        description,
        course,
        dietaryTags,
        isSignature,
      })
    );
    const existing = await packages.findOne({ slug });
    await packages.updateOne(
      { slug },
      {
        $set: {
          managerId: userIds.get(p.manager)!.toString(),
          categoryId: categoryIds.get(p.category)!,
          title: p.title,
          description: p.description,
          coverImage: p.image,
          galleryImages: [],
          pricePerPerson: p.price,
          minGuests: p.min,
          maxGuests: p.max,
          eventTypes: p.eventTypes,
          dietaryTags: p.dietary,
          menuItems: existing?.menuItems?.length ? existing.menuItems : menuItems,
          status: "published",
          updatedAt: now,
        },
        $setOnInsert: {
          slug,
          ratingAverage: 0,
          ratingCount: 0,
          createdAt: daysFromNow(-90),
        },
      },
      { upsert: true }
    );
    const doc = await packages.findOne({ slug });
    packageDocs.set(p.key, doc as PackageDoc & { _id: ObjectId });
  }
  console.log(`Seeded ${PACKAGES.length} published packages`);

  // 4) Bookings, payments, reviews
  let paymentCount = 0;
  let reviewCount = 0;
  for (const b of BOOKINGS) {
    const pkg = packageDocs.get(b.pkg)!;
    const customerId = userIds.get(b.customer)!;
    const customerSeed = USERS.find((u) => u.key === b.customer)!;
    const managerSeed = USERS.find((u) => u.key === PACKAGES.find((p) => p.key === b.pkg)!.manager)!;
    const categoryName = PACKAGES.find((p) => p.key === b.pkg)!.category;
    const created = daysFromNow(b.dayOffset - 10);
    const totalAmount = Math.round(pkg.pricePerPerson * b.guests * 100) / 100;

    const history: BookingDoc["statusHistory"] = [
      { status: "Pending", changedBy: customerId.toString(), changedByRole: "customer", note: "Booking request submitted", changedAt: created },
    ];
    const flow: BookingStatus[] = ["Confirmed", "Preparation", "In Progress", "Completed"];
    if (b.status === "Rejected" || b.status === "Cancelled") {
      history.push({
        status: b.status,
        changedBy:
          b.status === "Rejected"
            ? userIds.get(managerSeed.key)!.toString()
            : customerId.toString(),
        changedByRole: b.status === "Rejected" ? "manager" : "customer",
        note: b.status === "Rejected" ? "Fully booked on that date" : "Cancelled by customer",
        changedAt: daysFromNow(b.dayOffset - 8),
      });
    } else {
      const target = flow.indexOf(b.status);
      for (let i = 0; i <= target; i++) {
        history.push({
          status: flow[i]!,
          changedBy: userIds.get(managerSeed.key)!.toString(),
          changedByRole: "manager",
          note: `Moved to ${flow[i]}`,
          changedAt: daysFromNow(b.dayOffset - 9 + i),
        });
      }
    }

    const paymentStatus = b.paid ? "paid" : b.status === "Completed" ? "unpaid" : "unpaid";

    const bookingDoc: Omit<BookingDoc, "_id"> = {
      bookingCode: b.code,
      customerId: customerId.toString(),
      customerName: customerSeed.name,
      customerEmail: customerSeed.email,
      managerId: userIds.get(managerSeed.key)!.toString(),
      packageId: pkg._id,
      packageSnapshot: {
        packageId: pkg._id.toString(),
        title: pkg.title,
        coverImage: pkg.coverImage,
        pricePerPerson: pkg.pricePerPerson,
        categoryId: pkg.categoryId.toString(),
        categoryName,
        managerId: userIds.get(managerSeed.key)!.toString(),
        managerName: managerSeed.businessName || managerSeed.name,
        menuItems: pkg.menuItems,
      },
      eventDate: isoDate(daysFromNow(b.dayOffset)),
      eventTime: "19:00",
      eventType: b.eventType,
      venueAddress: b.venue,
      guestCount: b.guests,
      pricePerPerson: pkg.pricePerPerson,
      totalAmount,
      specialNotes: "Please arrange halal-certified ingredients and early setup access.",
      status: b.status,
      paymentStatus,
      ...(b.status === "Rejected" ? { rejectionReason: "Fully booked on that date" } : {}),
      ...(b.status === "Cancelled" ? { cancellationReason: "Cancelled by customer" } : {}),
      statusHistory: history,
      createdAt: created,
      updatedAt: now,
    };

    await bookings.updateOne(
      { bookingCode: b.code },
      { $set: bookingDoc },
      { upsert: true }
    );
    const savedBooking = await bookings.findOne({ bookingCode: b.code });

    if (b.paid && savedBooking) {
      const verifiedAt = daysFromNow(-(b.paidDaysAgo ?? 5));
      const paymentDoc: Omit<PaymentDoc, "_id"> = {
        bookingId: savedBooking._id!,
        bookingCode: b.code,
        customerId: customerId.toString(),
        managerId: bookingDoc.managerId,
        tranId: `TXN-${b.code}-SEED`,
        valId: `SEEDVAL${b.code.slice(-4)}`,
        bankTranId: `BANK${b.code.slice(-4)}`,
        amount: totalAmount,
        currency: "BDT",
        provider: "sslcommerz",
        status: "paid",
        cardType: "VISA-Dutch Bangla",
        verifiedAt,
        createdAt: verifiedAt,
        updatedAt: verifiedAt,
      };
      await payments.updateOne(
        { tranId: paymentDoc.tranId },
        { $set: paymentDoc },
        { upsert: true }
      );
      paymentCount++;
    }

    if (b.review && savedBooking) {
      await reviews.updateOne(
        { bookingId: savedBooking._id! },
        {
          $set: {
            bookingId: savedBooking._id!,
            packageId: pkg._id,
            customerId: customerId.toString(),
            customerName: customerSeed.name,
            managerId: bookingDoc.managerId,
            rating: b.review.rating,
            comment: b.review.comment,
            updatedAt: now,
          },
          $setOnInsert: { createdAt: daysFromNow(b.dayOffset + 2) },
        },
        { upsert: true }
      );
      reviewCount++;
    }
  }

  // 5) Recompute package ratings from seeded reviews
  const ratingStats = await reviews
    .aggregate<{ _id: ObjectId; avg: number; count: number }>([
      { $group: { _id: "$packageId", avg: { $avg: "$rating" }, count: { $sum: 1 } } },
    ])
    .toArray();
  for (const stat of ratingStats) {
    await packages.updateOne(
      { _id: stat._id },
      { $set: { ratingAverage: Math.round(stat.avg * 10) / 10, ratingCount: stat.count } }
    );
  }

  // 6) A few notifications for the demo customers
  for (const key of ["custAmina", "custKarim"]) {
    const recipientId = userIds.get(key)!.toString();
    const has = await notifications.countDocuments({ recipientId });
    if (has === 0) {
      await notifications.insertMany([
        {
          recipientId,
          type: "booking_status_updated",
          title: "Booking Confirmed",
          message: "Your booking has been confirmed by the catering manager.",
          link: "/dashboard/customer/bookings",
          isRead: false,
          createdAt: now,
        },
        {
          recipientId,
          type: "payment_verified",
          title: "Payment Confirmed",
          message: "Your full payment was verified successfully via SSLCommerz.",
          link: "/dashboard/customer/payments",
          isRead: false,
          createdAt: now,
        },
      ]);
    }
  }

  console.log(
    `Seeded ${BOOKINGS.length} bookings, ${paymentCount} verified payments, ${reviewCount} reviews`
  );
  console.log("\n===== DEMO CREDENTIALS =====");
  console.log(`Admin:    ${ADMIN_EMAIL} / ${ADMIN_PASSWORD}`);
  console.log(`Managers: saffron@, greenleaf@, ember@caterpro.demo / ${SHARED_PASSWORD}`);
  console.log(`Customers: amina@, karim@, sadia@, fahim@caterpro.demo / ${SHARED_PASSWORD}`);

  await closeDb();
}

seed().catch(async (err) => {
  console.error("Seed error:", err);
  await closeDb();
  process.exit(1);
});
