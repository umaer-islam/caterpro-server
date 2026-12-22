import { getCollections } from "../../config/db.js";

export async function getCustomerAnalytics(customerId: string) {
  const { bookings, payments } = getCollections();

  const [bookingStats, awaitingPayment, verifiedSpend] = await Promise.all([
    bookings
      .aggregate<{ _id: string; count: number; totalAmount: number }>([
        { $match: { customerId } },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
            totalAmount: { $sum: "$totalAmount" },
          },
        },
      ])
      .toArray(),

    bookings
      .aggregate<{ count: number; amountDue: number }>([
        {
          $match: {
            customerId,
            status: "Completed",
            paymentStatus: { $ne: "paid" },
          },
        },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            amountDue: { $sum: "$totalAmount" },
          },
        },
      ])
      .toArray(),

    payments
      .aggregate<{ totalSpent: number; paidCount: number }>([
        { $match: { customerId, status: "paid" } },
        {
          $group: {
            _id: null,
            totalSpent: { $sum: "$amount" },
            paidCount: { $sum: 1 },
          },
        },
      ])
      .toArray(),
  ]);

  const statusDistribution = bookingStats.map((s) => ({
    status: s._id,
    count: s.count,
  }));
  const totalBookings = bookingStats.reduce((sum, s) => sum + s.count, 0);

  return {
    totalBookings,
    statusDistribution,
    completedAwaitingPaymentCount: awaitingPayment[0]?.count ?? 0,
    completedAwaitingPaymentAmount: awaitingPayment[0]?.amountDue ?? 0,
    totalVerifiedSpent: verifiedSpend[0]?.totalSpent ?? 0,
    verifiedPaymentsCount: verifiedSpend[0]?.paidCount ?? 0,
  };
}

export async function getManagerAnalytics(managerId: string) {
  const { bookings, payments, packages } = getCollections();

  const [
    totalPackages,
    statusDistribution,
    revenueSummary,
    monthlyRevenue,
    popularPackages,
    awaitingPayment,
  ] = await Promise.all([
    packages.countDocuments({ managerId }),

    bookings
      .aggregate<{ _id: string; count: number }>([
        { $match: { managerId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ])
      .toArray(),

    payments
      .aggregate<{ totalRevenue: number; verifiedTransactions: number }>([
        { $match: { managerId, status: "paid" } },
        {
          $group: {
            _id: null,
            totalRevenue: { $sum: "$amount" },
            verifiedTransactions: { $sum: 1 },
          },
        },
      ])
      .toArray(),

    payments
      .aggregate<{ _id: string; revenue: number; transactions: number }>([
        { $match: { managerId, status: "paid" } },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m",
                date: { $ifNull: ["$verifiedAt", "$createdAt"] },
              },
            },
            revenue: { $sum: "$amount" },
            transactions: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 12 },
      ])
      .toArray(),

    bookings
      .aggregate<{
        _id: string;
        title: string;
        bookingCount: number;
        totalGuests: number;
      }>([
        { $match: { managerId, status: { $nin: ["Rejected", "Cancelled"] } } },
        {
          $group: {
            _id: "$packageId",
            title: { $first: "$packageSnapshot.title" },
            bookingCount: { $sum: 1 },
            totalGuests: { $sum: "$guestCount" },
          },
        },
        { $sort: { bookingCount: -1, totalGuests: -1 } },
        { $limit: 5 },
      ])
      .toArray(),

    bookings
      .aggregate<{ count: number; amount: number }>([
        {
          $match: {
            managerId,
            status: "Completed",
            paymentStatus: { $ne: "paid" },
          },
        },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            amount: { $sum: "$totalAmount" },
          },
        },
      ])
      .toArray(),
  ]);

  const totalBookings = statusDistribution.reduce((sum, s) => sum + s.count, 0);

  return {
    totalPackages,
    totalBookings,
    totalRevenue: revenueSummary[0]?.totalRevenue ?? 0,
    verifiedTransactions: revenueSummary[0]?.verifiedTransactions ?? 0,
    completedAwaitingPaymentCount: awaitingPayment[0]?.count ?? 0,
    completedAwaitingPaymentAmount: awaitingPayment[0]?.amount ?? 0,
    statusDistribution: statusDistribution.map((s) => ({
      status: s._id,
      count: s.count,
    })),
    monthlyRevenue: monthlyRevenue.map((m) => ({
      month: m._id,
      revenue: m.revenue,
      transactions: m.transactions,
    })),
    popularPackages: popularPackages.map((p) => ({
      packageId: p._id.toString(),
      title: p.title,
      bookingCount: p.bookingCount,
      totalGuests: p.totalGuests,
    })),
  };
}

export async function getAdminAnalytics() {
  const { users, categories, packages, bookings, payments } = getCollections();

  const [
    usersByRole,
    totalCategories,
    packagesByStatus,
    statusDistribution,
    revenueSummary,
    monthlyRevenue,
    popularPackages,
    awaitingPayment,
  ] = await Promise.all([
    users
      .aggregate<{ _id: string; count: number }>([
        { $group: { _id: { $ifNull: ["$role", "customer"] }, count: { $sum: 1 } } },
      ])
      .toArray(),

    categories.countDocuments(),

    packages
      .aggregate<{ _id: string; count: number }>([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
      .toArray(),

    bookings
      .aggregate<{ _id: string; count: number }>([
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ])
      .toArray(),

    payments
      .aggregate<{ totalRevenue: number; verifiedTransactions: number }>([
        { $match: { status: "paid" } },
        {
          $group: {
            _id: null,
            totalRevenue: { $sum: "$amount" },
            verifiedTransactions: { $sum: 1 },
          },
        },
      ])
      .toArray(),

    payments
      .aggregate<{ _id: string; revenue: number; transactions: number }>([
        { $match: { status: "paid" } },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m",
                date: { $ifNull: ["$verifiedAt", "$createdAt"] },
              },
            },
            revenue: { $sum: "$amount" },
            transactions: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 12 },
      ])
      .toArray(),

    bookings
      .aggregate<{
        _id: string;
        title: string;
        managerName: string;
        bookingCount: number;
        totalGuests: number;
      }>([
        { $match: { status: { $nin: ["Rejected", "Cancelled"] } } },
        {
          $group: {
            _id: "$packageId",
            title: { $first: "$packageSnapshot.title" },
            managerName: { $first: "$packageSnapshot.managerName" },
            bookingCount: { $sum: 1 },
            totalGuests: { $sum: "$guestCount" },
          },
        },
        { $sort: { bookingCount: -1, totalGuests: -1 } },
        { $limit: 6 },
      ])
      .toArray(),

    bookings
      .aggregate<{ count: number; amount: number }>([
        { $match: { status: "Completed", paymentStatus: { $ne: "paid" } } },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            amount: { $sum: "$totalAmount" },
          },
        },
      ])
      .toArray(),
  ]);

  const roleCounts = usersByRole.reduce<Record<string, number>>((acc, item) => {
    acc[item._id] = item.count;
    return acc;
  }, {});

  const totalUsers = usersByRole.reduce((sum, r) => sum + r.count, 0);
  const totalPackages = packagesByStatus.reduce((sum, p) => sum + p.count, 0);
  const totalBookings = statusDistribution.reduce((sum, b) => sum + b.count, 0);

  return {
    totalUsers,
    usersByRole: roleCounts,
    totalCategories,
    totalPackages,
    packagesByStatus: packagesByStatus.map((p) => ({ status: p._id, count: p.count })),
    totalBookings,
    totalRevenue: revenueSummary[0]?.totalRevenue ?? 0,
    verifiedTransactions: revenueSummary[0]?.verifiedTransactions ?? 0,
    completedAwaitingPaymentCount: awaitingPayment[0]?.count ?? 0,
    completedAwaitingPaymentAmount: awaitingPayment[0]?.amount ?? 0,
    statusDistribution: statusDistribution.map((s) => ({
      status: s._id,
      count: s.count,
    })),
    monthlyRevenue: monthlyRevenue.map((m) => ({
      month: m._id,
      revenue: m.revenue,
      transactions: m.transactions,
    })),
    popularPackages: popularPackages.map((p) => ({
      packageId: p._id.toString(),
      title: p.title,
      managerName: p.managerName,
      bookingCount: p.bookingCount,
      totalGuests: p.totalGuests,
    })),
  };
}
