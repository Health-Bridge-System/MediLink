import { Prisma } from '@prisma/client';

// Reports have no tables of their own: they are queries over the ERD tables.
const num = (v) => (v === null || v === undefined ? 0 : Number(v));
const dayKey = (d) => new Date(d).toISOString().slice(0, 10);

export class ReportsService {
  constructor({ prisma }) {
    this.prisma = prisma;
  }

  async dashboard({ days }, { includeFinance = false } = {}) {
    const now = new Date();
    const since = new Date(now);
    since.setDate(since.getDate() - (days - 1));
    since.setHours(0, 0, 0, 0);
    const startOfToday = new Date(new Date().setHours(0, 0, 0, 0));
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

    const [
      patients,
      ordersToday,
      openItems,
      criticalAlerts,
      pendingAi,
      revenueMonth,
      outstanding,
      turnaround,
      perDay,
      revenueByMonth,
      workload,
      topServices,
      topDiagnoses,
      flags,
    ] = await Promise.all([
      this.prisma.patient.count(),
      this.prisma.order.count({ where: { orderDate: { gte: startOfToday } } }),
      this.prisma.orderItem.count({ where: { status: { in: ['ORDERED', 'IN_PROGRESS'] } } }),
      this.prisma.cdssAlert.count({ where: { severity: 'CRITICAL', createdAt: { gte: since } } }),
      this.prisma.cdssResult.count({ where: { reviewStatus: 'PENDING' } }),
      this.prisma.payment.aggregate({ _sum: { amount: true }, where: { paidAt: { gte: startOfMonth } } }),
      this.prisma.$queryRaw`
        SELECT COALESCE(SUM(i.total - COALESCE(p.paid, 0)), 0) AS balance
        FROM invoice i
        LEFT JOIN (SELECT invoice_id, SUM(amount) AS paid FROM payment GROUP BY invoice_id) p ON p.invoice_id = i.invoice_id
        WHERE i.payment_status <> 'PAID'`,
      this.prisma.$queryRaw`
        SELECT s.type AS type, AVG(TIMESTAMPDIFF(MINUTE, oi.created_at, oi.completed_at)) AS minutes
        FROM order_item oi JOIN service s ON s.service_id = oi.service_id
        WHERE oi.completed_at IS NOT NULL AND oi.completed_at >= ${since}
        GROUP BY s.type`,
      this.prisma.$queryRaw`
        SELECT DATE(oi.created_at) AS day, s.type AS type, COUNT(*) AS n
        FROM order_item oi JOIN service s ON s.service_id = oi.service_id
        WHERE oi.created_at >= ${since}
        GROUP BY day, s.type ORDER BY day`,
      this.prisma.$queryRaw`
        SELECT DATE_FORMAT(paid_at, '%Y-%m') AS month, SUM(amount) AS total
        FROM payment WHERE paid_at >= ${sixMonthsAgo}
        GROUP BY month ORDER BY month`,
      this.prisma.$queryRaw`
        SELECT st.full_name AS name, st.role AS role, COUNT(*) AS n
        FROM order_item oi JOIN staff st ON st.staff_id = oi.performed_by
        WHERE oi.status = 'COMPLETED' AND oi.completed_at >= ${since}
        GROUP BY st.staff_id, st.full_name, st.role ORDER BY n DESC LIMIT 8`,
      this.prisma.$queryRaw`
        SELECT s.name AS name, s.type AS type, COUNT(*) AS n
        FROM order_item oi JOIN service s ON s.service_id = oi.service_id
        WHERE oi.created_at >= ${since}
        GROUP BY s.service_id, s.name, s.type ORDER BY n DESC LIMIT 6`,
      this.prisma.$queryRaw`
        SELECT icd10_code AS code, MAX(description) AS description, COUNT(*) AS n
        FROM diagnosis GROUP BY icd10_code ORDER BY n DESC LIMIT 6`,
      this.prisma.labResult.groupBy({ by: ['flag'], _count: { _all: true } }),
    ]);

    // Fill days with no orders so the chart has a continuous axis.
    const series = new Map();
    for (let d = new Date(since); d <= now; d.setDate(d.getDate() + 1)) series.set(dayKey(d), { day: dayKey(d), LAB: 0, RADIOLOGY: 0 });
    for (const row of perDay) {
      const entry = series.get(dayKey(row.day));
      if (entry) entry[row.type] = num(row.n);
    }

    const tat = Object.fromEntries(turnaround.map((r) => [r.type, Math.round(num(r.minutes))]));

    const result = {
      kpis: {
        patients,
        ordersToday,
        openItems,
        criticalAlerts,
        pendingAi,
        revenueMonth: num(revenueMonth._sum.amount ?? new Prisma.Decimal(0)),
        outstanding: num(outstanding[0]?.balance),
        turnaroundLabMin: tat.LAB ?? null,
        turnaroundRadMin: tat.RADIOLOGY ?? null,
      },
      testsPerDay: [...series.values()],
      revenueByMonth: revenueByMonth.map((r) => ({ month: r.month, total: num(r.total) })),
      workload: workload.map((r) => ({ name: r.name, role: r.role, count: num(r.n) })),
      topServices: topServices.map((r) => ({ name: r.name, type: r.type, count: num(r.n) })),
      topDiagnoses: topDiagnoses.map((r) => ({ code: r.code, description: r.description, count: num(r.n) })),
      resultFlags: Object.fromEntries(flags.map((f) => [f.flag, f._count._all])),
    };

    // Revenue and balances are billing data, so only administrators get them.
    if (!includeFinance) {
      result.kpis.revenueMonth = null;
      result.kpis.outstanding = null;
      result.revenueByMonth = null;
    }
    return result;
  }

  // Full report for a period: patient statistics, financial insights and system performance.
  async analytics({ from, to }) {
    const p = this.prisma;
    const range = { gte: from, lte: to };
    const [
      newPatients,
      totalPatients,
      genderRows,
      ageRows,
      patientsByMonth,
      appointmentRows,
      invoiced,
      collected,
      outstandingRows,
      byMethod,
      byServiceType,
      revenueByMonth,
      topServicesRevenue,
      icdRevenue,
      turnaround,
      itemStatus,
      cdssReview,
      criticalAlerts,
      hl7Rows,
      busiestHours,
    ] = await Promise.all([
      p.patient.count({ where: { createdAt: range } }),
      p.patient.count(),
      p.patient.groupBy({ by: ['gender'], _count: { _all: true } }),
      p.$queryRaw`
        SELECT CASE
          WHEN TIMESTAMPDIFF(YEAR, birth_date, CURDATE()) < 18 THEN '0-17'
          WHEN TIMESTAMPDIFF(YEAR, birth_date, CURDATE()) < 35 THEN '18-34'
          WHEN TIMESTAMPDIFF(YEAR, birth_date, CURDATE()) < 50 THEN '35-49'
          WHEN TIMESTAMPDIFF(YEAR, birth_date, CURDATE()) < 65 THEN '50-64'
          ELSE '65+' END AS band, COUNT(*) AS n
        FROM patient GROUP BY band ORDER BY band`,
      p.$queryRaw`
        SELECT DATE_FORMAT(created_at, '%Y-%m') AS month, COUNT(*) AS n
        FROM patient WHERE created_at BETWEEN ${from} AND ${to}
        GROUP BY month ORDER BY month`,
      p.appointment.groupBy({ by: ['status'], where: { dateTime: range }, _count: { _all: true } }),
      p.invoice.aggregate({ where: { createdAt: range }, _sum: { total: true }, _count: { _all: true } }),
      p.payment.aggregate({ where: { paidAt: range }, _sum: { amount: true }, _count: { _all: true } }),
      p.$queryRaw`
        SELECT COALESCE(SUM(i.total - COALESCE(pp.paid, 0)), 0) AS balance, COUNT(*) AS n
        FROM invoice i
        LEFT JOIN (SELECT invoice_id, SUM(amount) AS paid FROM payment GROUP BY invoice_id) pp ON pp.invoice_id = i.invoice_id
        WHERE i.payment_status <> 'PAID'`,
      p.payment.groupBy({ by: ['method'], where: { paidAt: range }, _sum: { amount: true }, _count: { _all: true } }),
      p.$queryRaw`
        SELECT s.type AS type, SUM(ii.price) AS total, COUNT(*) AS n
        FROM invoice_item ii
        JOIN invoice i ON i.invoice_id = ii.invoice_id
        JOIN order_item oi ON oi.item_id = ii.order_item_id
        JOIN service s ON s.service_id = oi.service_id
        WHERE i.created_at BETWEEN ${from} AND ${to}
        GROUP BY s.type`,
      p.$queryRaw`
        SELECT m.month, COALESCE(inv.total, 0) AS invoiced, COALESCE(pay.total, 0) AS collected FROM
          (SELECT DATE_FORMAT(created_at, '%Y-%m') AS month FROM invoice WHERE created_at BETWEEN ${from} AND ${to}
           UNION SELECT DATE_FORMAT(paid_at, '%Y-%m') FROM payment WHERE paid_at BETWEEN ${from} AND ${to}) m
        LEFT JOIN (SELECT DATE_FORMAT(created_at, '%Y-%m') AS month, SUM(total) AS total FROM invoice
                   WHERE created_at BETWEEN ${from} AND ${to} GROUP BY month) inv ON inv.month = m.month
        LEFT JOIN (SELECT DATE_FORMAT(paid_at, '%Y-%m') AS month, SUM(amount) AS total FROM payment
                   WHERE paid_at BETWEEN ${from} AND ${to} GROUP BY month) pay ON pay.month = m.month
        ORDER BY m.month`,
      p.$queryRaw`
        SELECT s.name AS name, s.type AS type, COUNT(*) AS n, SUM(ii.price) AS total
        FROM invoice_item ii
        JOIN invoice i ON i.invoice_id = ii.invoice_id
        JOIN order_item oi ON oi.item_id = ii.order_item_id
        JOIN service s ON s.service_id = oi.service_id
        WHERE i.created_at BETWEEN ${from} AND ${to}
        GROUP BY s.service_id, s.name, s.type ORDER BY total DESC LIMIT 10`,
      p.$queryRaw`
        SELECT ii.icd10_code AS code,
               (SELECT d.description FROM diagnosis d WHERE d.icd10_code = ii.icd10_code LIMIT 1) AS description,
               COUNT(*) AS n, SUM(ii.price) AS total
        FROM invoice_item ii
        JOIN invoice i ON i.invoice_id = ii.invoice_id
        WHERE i.created_at BETWEEN ${from} AND ${to} AND ii.icd10_code IS NOT NULL
        GROUP BY ii.icd10_code ORDER BY total DESC LIMIT 10`,
      p.$queryRaw`
        SELECT s.type AS type, COUNT(*) AS n,
               AVG(TIMESTAMPDIFF(MINUTE, oi.created_at, oi.completed_at)) AS avg_min,
               MAX(TIMESTAMPDIFF(MINUTE, oi.created_at, oi.completed_at)) AS max_min
        FROM order_item oi JOIN service s ON s.service_id = oi.service_id
        WHERE oi.completed_at BETWEEN ${from} AND ${to}
        GROUP BY s.type`,
      p.orderItem.groupBy({ by: ['status'], where: { createdAt: range }, _count: { _all: true } }),
      p.cdssResult.groupBy({ by: ['reviewStatus'], where: { createdAt: range }, _count: { _all: true } }),
      p.cdssAlert.groupBy({ by: ['severity'], where: { createdAt: range }, _count: { _all: true } }),
      p.hl7Message.groupBy({ by: ['direction', 'status'], where: { createdAt: range }, _count: { _all: true } }),
      p.$queryRaw`
        SELECT HOUR(created_at) AS hour, COUNT(*) AS n FROM order_item
        WHERE created_at BETWEEN ${from} AND ${to} GROUP BY hour ORDER BY hour`,
    ]);

    const count = (rows, key) => Object.fromEntries(rows.map((r) => [r[key], r._count._all]));
    const appointments = count(appointmentRows, 'status');
    const apptTotal = Object.values(appointments).reduce((a, b) => a + b, 0);
    const outbound = hl7Rows.filter((r) => r.direction === 'OUTBOUND');
    const hl7Sent = outbound.reduce((a, r) => a + r._count._all, 0);
    const hl7Acked = outbound.filter((r) => r.status === 'ACKED').reduce((a, r) => a + r._count._all, 0);
    const reviews = count(cdssReview, 'reviewStatus');
    const reviewed = (reviews.ACCEPTED ?? 0) + (reviews.REJECTED ?? 0);
    const invoicedTotal = num(invoiced._sum.total);
    const collectedTotal = num(collected._sum.amount);

    return {
      period: { from, to },
      patients: {
        total: totalPatients,
        new: newPatients,
        byGender: count(genderRows, 'gender'),
        byAge: ageRows.map((r) => ({ band: r.band, count: num(r.n) })),
        newByMonth: patientsByMonth.map((r) => ({ month: r.month, count: num(r.n) })),
        appointments: {
          total: apptTotal,
          byStatus: appointments,
          completionRate: apptTotal ? (appointments.COMPLETED ?? 0) / apptTotal : null,
          noShowRate: apptTotal ? (appointments.NO_SHOW ?? 0) / apptTotal : null,
        },
      },
      finance: {
        invoiced: invoicedTotal,
        invoices: invoiced._count._all,
        collected: collectedTotal,
        payments: collected._count._all,
        collectionRate: invoicedTotal ? collectedTotal / invoicedTotal : null,
        outstanding: num(outstandingRows[0]?.balance),
        openInvoices: num(outstandingRows[0]?.n),
        byMethod: byMethod.map((r) => ({ method: r.method, total: num(r._sum.amount), count: r._count._all })),
        byServiceType: byServiceType.map((r) => ({ type: r.type, total: num(r.total), count: num(r.n) })),
        byMonth: revenueByMonth.map((r) => ({ month: r.month, invoiced: num(r.invoiced), collected: num(r.collected) })),
        topServices: topServicesRevenue.map((r) => ({ name: r.name, type: r.type, count: num(r.n), total: num(r.total) })),
        byDiagnosis: icdRevenue.map((r) => ({ code: r.code, description: r.description, count: num(r.n), total: num(r.total) })),
      },
      performance: {
        turnaround: turnaround.map((r) => ({ type: r.type, completed: num(r.n), avgMinutes: Math.round(num(r.avg_min)), maxMinutes: num(r.max_min) })),
        itemsByStatus: count(itemStatus, 'status'),
        ordersByHour: busiestHours.map((r) => ({ hour: num(r.hour), count: num(r.n) })),
        cdss: {
          results: Object.values(reviews).reduce((a, b) => a + b, 0),
          byReview: reviews,
          acceptanceRate: reviewed ? (reviews.ACCEPTED ?? 0) / reviewed : null,
          alertsBySeverity: count(criticalAlerts, 'severity'),
        },
        hl7: { sent: hl7Sent, acked: hl7Acked, ackRate: hl7Sent ? hl7Acked / hl7Sent : null, failed: outbound.filter((r) => r.status === 'FAILED').reduce((a, r) => a + r._count._all, 0) },
      },
    };
  }
}
