import { ObjectId } from "mongodb";
import { closeDb, connectDb, getCollections } from "./config/db.js";
import { slugify } from "./utils/ids.js";

async function seed() {
  await connectDb();
  const { categories, packages, users } = getCollections();

  const existingCategories = await categories.countDocuments();
  if (existingCategories === 0) {
    const now = new Date();
    const categorySeeds = [
      {
        name: "Wedding Feasts",
        slug: "wedding-feasts",
        description: "Grand multi-course banquets crafted for weddings, holud, and receptions.",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        name: "Corporate Events",
        slug: "corporate-events",
        description: "Executive luncheons, conferences, and boardroom hospitality.",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        name: "Private Celebrations",
        slug: "private-celebrations",
        description: "Curated menus for birthdays, anniversaries, and family gatherings.",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        name: "Live Grill & BBQ",
        slug: "live-grill-bbq",
        description: "Interactive charcoal stations, kebabs, and smoky gourmet platters.",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ];
    await categories.insertMany(categorySeeds);
    console.log("Seeded default categories");
  }

  let sampleManager = await users.findOne({ role: "manager" });
  if (!sampleManager) {
    const now = new Date();
    const managerId = new ObjectId();
    await users.insertOne({
      _id: managerId,
      id: managerId.toString(),
      name: "Saffron Table Catering",
      email: "manager@caterpro.demo",
      role: "manager",
      status: "active",
      businessName: "Saffron Table Catering",
      createdAt: now,
      updatedAt: now,
    });
    sampleManager = await users.findOne({ _id: managerId });
    console.log("Seeded demo manager account (manager@caterpro.demo)");
  }

  const existingPackages = await packages.countDocuments();
  if (existingPackages === 0 && sampleManager) {
    const allCats = await categories.find({}).toArray();
    const catBySlug = new Map(allCats.map((c) => [c.slug, c._id!]));
    const managerId = sampleManager.id ?? sampleManager._id.toString();
    const now = new Date();

    const samplePackages = [
      {
        managerId,
        categoryId: catBySlug.get("wedding-feasts") ?? allCats[0]!._id!,
        title: "Royal Heritage Wedding Banquet",
        slug: slugify("Royal Heritage Wedding Banquet"),
        description:
          "Traditional Dhaka kacchi biryani, slow-braised beef rezala, shahi roast, and live jali kebab station tailored for grand receptions.",
        coverImage:
          "https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=1200&q=80",
        galleryImages: [],
        pricePerPerson: 1450,
        minGuests: 100,
        maxGuests: 1500,
        eventTypes: ["wedding", "reception", "anniversary"],
        dietaryTags: ["halal"],
        status: "published" as const,
        ratingAverage: 4.9,
        ratingCount: 18,
        menuItems: [
          {
            _id: new ObjectId().toString(),
            name: "Shahi Jali Kebab & Mint Chutney",
            description: "Hand-minced spiced beef patties with fresh herb dip.",
            course: "starter" as const,
            dietaryTags: ["halal"],
            isSignature: true,
          },
          {
            _id: new ObjectId().toString(),
            name: "Old Dhaka Mutton Kacchi Biryani",
            description: "Saffron basmati rice layered with marinated mutton and baby potatoes.",
            course: "main" as const,
            dietaryTags: ["halal"],
            isSignature: true,
          },
          {
            _id: new ObjectId().toString(),
            name: "Shahi Zafrani Firni",
            description: "Chilled stone-ground rice pudding topped with pistachios.",
            course: "dessert" as const,
            dietaryTags: ["halal", "vegetarian"],
            isSignature: false,
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
      {
        managerId,
        categoryId: catBySlug.get("corporate-events") ?? allCats[0]!._id!,
        title: "Executive Summit Buffet",
        slug: slugify("Executive Summit Buffet"),
        description:
          "Balanced Mediterranean and continental buffet designed for conferences, workshops, and corporate town halls.",
        coverImage:
          "https://images.unsplash.com/photo-1530103862676-de8c9debad1d?auto=format&fit=crop&w=1200&q=80",
        galleryImages: [],
        pricePerPerson: 950,
        minGuests: 30,
        maxGuests: 500,
        eventTypes: ["corporate", "conference", "seminar"],
        dietaryTags: ["halal", "vegetarian"],
        status: "published" as const,
        ratingAverage: 4.7,
        ratingCount: 12,
        menuItems: [
          {
            _id: new ObjectId().toString(),
            name: "Roasted Mezze & Herb Hummus",
            description: "Warm pita, olive tapenade, and roasted chickpeas.",
            course: "starter" as const,
            dietaryTags: ["vegan", "halal"],
            isSignature: false,
          },
          {
            _id: new ObjectId().toString(),
            name: "Herb-Crusted Grilled Chicken & Wild Rice",
            description: "Served with seasonal steamed greens and garlic jus.",
            course: "main" as const,
            dietaryTags: ["halal", "gluten-free"],
            isSignature: true,
          },
          {
            _id: new ObjectId().toString(),
            name: "Artisanal Iced Mint Lemonade",
            description: "Freshly pressed citrus cooler.",
            course: "beverage" as const,
            dietaryTags: ["vegan", "gluten-free"],
            isSignature: false,
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
      {
        managerId,
        categoryId: catBySlug.get("private-celebrations") ?? allCats[0]!._id!,
        title: "Garden Soirée Plated Dinner",
        slug: slugify("Garden Soiree Plated Dinner"),
        description:
          "Intimate chef-curated dining experience ideal for milestone birthdays, engagements, and rooftop dinners.",
        coverImage:
          "https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1200&q=80",
        galleryImages: [],
        pricePerPerson: 1200,
        minGuests: 15,
        maxGuests: 120,
        eventTypes: ["birthday", "anniversary", "private-dinner"],
        dietaryTags: ["halal", "gluten-free"],
        status: "published" as const,
        ratingAverage: 4.8,
        ratingCount: 9,
        menuItems: [
          {
            _id: new ObjectId().toString(),
            name: "Crispy Lotus Stem & Honey Chili Glaze",
            description: "Lightly tossed crunchy appetizer with toasted sesame.",
            course: "starter" as const,
            dietaryTags: ["vegetarian"],
            isSignature: true,
          },
          {
            _id: new ObjectId().toString(),
            name: "Pan-Seared Salmon & Lemon Butter Herb",
            description: "Accompanied by truffle mashed potatoes.",
            course: "main" as const,
            dietaryTags: ["halal", "gluten-free"],
            isSignature: true,
          },
          {
            _id: new ObjectId().toString(),
            name: "Dark Chocolate Ganache Tart",
            description: "Rich cocoa pastry with sea salt caramel drizzle.",
            course: "dessert" as const,
            dietaryTags: ["vegetarian"],
            isSignature: false,
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
    ];

    await packages.insertMany(samplePackages);
    console.log("Seeded 3 published catering packages");
  }

  await closeDb();
}

seed().catch(async (err) => {
  console.error("Seed error:", err);
  await closeDb();
  process.exit(1);
});
