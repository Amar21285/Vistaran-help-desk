import React, { useMemo } from 'react';
import {
    ResponsiveContainer,
    PieChart,
    Pie,
    Cell,
    Tooltip,
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    LabelList,
    Legend,
} from 'recharts';
import {
    AmcWarrantyReminder,
    AssetStatus,
    AttendanceRecord,
    AttendanceStatus,
    InternetVendor,
    InventoryItem,
    Invoice,
    MaintenanceTask,
    PurchaseOrder,
    ReceivingChallan,
    ReimbursementRequest,
    ReimbursementStatus,
    Vendor,
} from '../../types';
import { getDaysUntilDate } from '../../utils/automation';

interface OperationsAnalyticsSectionProps {
    inventory: InventoryItem[];
    attendance: AttendanceRecord[];
    reimbursements: ReimbursementRequest[];
    internetVendors: InternetVendor[];
    vendors: Vendor[];
    challans: ReceivingChallan[];
    invoices: Invoice[];
    purchaseOrders: PurchaseOrder[];
    amcReminders: AmcWarrantyReminder[];
    maintenanceTasks: MaintenanceTask[];
    startDate: Date;
    endDate: Date;
    onOpenReportsTab: () => void;
    onOpenAmcTab: () => void;
    onOpenMaintenanceTab: () => void;
}

const formatInr = (val: number) => `₹${Math.round(val).toLocaleString('en-IN')}`;

const DonutCard: React.FC<{
    title: string;
    icon: string;
    centerValue: string | number;
    centerLabel: string;
    data: { name: string; value: number; color: string; sub?: string }[];
}> = ({ title, icon, centerValue, centerLabel, data }) => {
    const total = data.reduce((s, d) => s + d.value, 0);
    const chartData = total > 0 ? data.filter(d => d.value > 0) : [{ name: 'No Data', value: 1, color: '#E2E8F0' }];

    return (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-5">
            <h4 className="text-sm font-black text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                <i className={`${icon} text-blue-600`}></i>
                {title}
            </h4>
            <div className="flex items-center justify-between gap-2 h-52">
                <div className="w-1/2 h-full relative">
                    <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                            <Pie
                                data={chartData}
                                dataKey="value"
                                innerRadius="60%"
                                outerRadius="86%"
                                paddingAngle={total > 0 ? 2 : 0}
                                stroke="none"
                            >
                                {chartData.map((entry, idx) => (
                                    <Cell key={idx} fill={entry.color} />
                                ))}
                            </Pie>
                            <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                        </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-1 text-center">
                        <span className="text-lg font-black text-slate-900 dark:text-white leading-none">{centerValue}</span>
                        <span className="text-[10px] font-bold text-slate-400 mt-1">{centerLabel}</span>
                    </div>
                </div>
                <div className="w-1/2 space-y-2 pl-2 overflow-y-auto max-h-48">
                    {data.map(item => {
                        const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
                        return (
                            <div key={item.name} className="flex items-start gap-2">
                                <span className="w-2.5 h-2.5 rounded-full mt-1 shrink-0" style={{ backgroundColor: item.color }}></span>
                                <div className="text-xs leading-tight min-w-0">
                                    <p className="font-bold text-slate-700 dark:text-slate-200 truncate">{item.name}</p>
                                    <p className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">
                                        {item.sub ? item.sub : `${item.value} (${pct}%)`}
                                    </p>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};

const OperationsAnalyticsSection: React.FC<OperationsAnalyticsSectionProps> = ({
    inventory,
    attendance,
    reimbursements,
    internetVendors,
    vendors,
    challans,
    invoices,
    purchaseOrders,
    amcReminders,
    maintenanceTasks,
    startDate,
    endDate,
    onOpenReportsTab,
    onOpenAmcTab,
    onOpenMaintenanceTab,
}) => {
    // 1. Asset Master Analytics
    const assetStats = useMemo(() => {
        const totalItems = inventory.length;
        const totalQty = inventory.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
        const lowStock = inventory.filter(i => Number(i.quantity) <= Number(i.minStock || 0) && i.assetStatus !== AssetStatus.SOLD && i.assetStatus !== AssetStatus.SCRAPPED).length;
        const soldItems = inventory.filter(i => i.assetStatus === AssetStatus.SOLD);
        const soldTotal = soldItems.reduce((s, i) => s + (Number(i.salePrice) || 0), 0);

        const byStatus = [
            { name: 'In Use', value: inventory.filter(i => (i.assetStatus || AssetStatus.IN_USE) === AssetStatus.IN_USE).length, color: '#2563EB' },
            { name: 'Spare', value: inventory.filter(i => i.assetStatus === AssetStatus.SPARE).length, color: '#10B981' },
            { name: 'Repair', value: inventory.filter(i => i.assetStatus === AssetStatus.REPAIR).length, color: '#F59E0B' },
            { name: 'Sold', value: soldItems.length, color: '#8B5CF6', sub: `${soldItems.length} (${formatInr(soldTotal)})` },
            { name: 'Scrapped', value: inventory.filter(i => i.assetStatus === AssetStatus.SCRAPPED).length, color: '#EF4444' },
        ];

        const catMap: Record<string, number> = {};
        inventory.forEach(i => {
            const cat = i.category || 'Other';
            catMap[cat] = (catMap[cat] || 0) + (Number(i.quantity) || 1);
        });
        const topCategories = Object.entries(catMap)
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 6);

        return { totalItems, totalQty, lowStock, soldCount: soldItems.length, soldTotal, byStatus, topCategories };
    }, [inventory]);

    // 2. Staff Presence / Attendance Analytics (Date-filtered)
    const attendanceStats = useMemo(() => {
        const filtered = attendance.filter(a => {
            const d = new Date(`${a.date.slice(0, 10)}T00:00:00`);
            return d >= startDate && d <= endDate;
        });

        const present = filtered.filter(a => a.status === AttendanceStatus.PRESENT).length;
        const late = filtered.filter(a => a.status === AttendanceStatus.LATE).length;
        const absent = filtered.filter(a => a.status === AttendanceStatus.ABSENT).length;
        const onLeave = filtered.filter(a => a.status === AttendanceStatus.ON_LEAVE).length;
        const holiday = filtered.filter(a => a.status === AttendanceStatus.HOLIDAY).length;

        const byStatus = [
            { name: 'Present', value: present, color: '#10B981' },
            { name: 'Late', value: late, color: '#F59E0B' },
            { name: 'Absent', value: absent, color: '#EF4444' },
            { name: 'On Leave', value: onLeave, color: '#3B82F6' },
            { name: 'Holiday', value: holiday, color: '#94A3B8' },
        ];

        const dailyMap: Record<string, { date: string; present: number; late: number; absent: number }> = {};
        filtered.forEach(a => {
            const key = a.date.slice(0, 10);
            if (!dailyMap[key]) dailyMap[key] = { date: key, present: 0, late: 0, absent: 0 };
            if (a.status === AttendanceStatus.PRESENT) dailyMap[key].present++;
            else if (a.status === AttendanceStatus.LATE) dailyMap[key].late++;
            else if (a.status === AttendanceStatus.ABSENT) dailyMap[key].absent++;
        });
        const dailyTrend = Object.values(dailyMap)
            .sort((a, b) => a.date.localeCompare(b.date))
            .slice(-10)
            .map(d => ({
                ...d,
                label: new Date(`${d.date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
            }));

        return { total: filtered.length, present, late, absent, byStatus, dailyTrend };
    }, [attendance, startDate, endDate]);

    // 3. Petty Cash Ledger Analytics (Date-filtered)
    const pettyCashStats = useMemo(() => {
        const filtered = reimbursements.filter(r => {
            const d = new Date(`${r.date.slice(0, 10)}T00:00:00`);
            return d >= startDate && d <= endDate;
        });

        const totalAmt = filtered.reduce((s, r) => s + (Number(r.amount) || 0), 0);
        const paidAmt = filtered.filter(r => r.status === ReimbursementStatus.PAID).reduce((s, r) => s + (Number(r.amount) || 0), 0);
        const pendingAmt = filtered.filter(r => r.status === ReimbursementStatus.PENDING).reduce((s, r) => s + (Number(r.amount) || 0), 0);
        const approvedAmt = filtered.filter(r => r.status === ReimbursementStatus.APPROVED).reduce((s, r) => s + (Number(r.amount) || 0), 0);
        const rejectedAmt = filtered.filter(r => r.status === ReimbursementStatus.REJECTED).reduce((s, r) => s + (Number(r.amount) || 0), 0);

        const byStatus = [
            { name: 'Paid', value: paidAmt, color: '#10B981', sub: formatInr(paidAmt) },
            { name: 'Approved', value: approvedAmt, color: '#2563EB', sub: formatInr(approvedAmt) },
            { name: 'Pending', value: pendingAmt, color: '#F59E0B', sub: formatInr(pendingAmt) },
            { name: 'Rejected', value: rejectedAmt, color: '#EF4444', sub: formatInr(rejectedAmt) },
        ];

        const catMap: Record<string, number> = {};
        filtered.forEach(r => {
            const c = r.category || 'General';
            catMap[c] = (catMap[c] || 0) + (Number(r.amount) || 0);
        });
        const byCategory = Object.entries(catMap)
            .map(([name, amount]) => ({ name, amount: Math.round(amount) }))
            .sort((a, b) => b.amount - a.amount)
            .slice(0, 6);

        return { count: filtered.length, totalAmt, paidAmt, pendingAmt, byStatus, byCategory };
    }, [reimbursements, startDate, endDate]);

    // 4. ISP / Network Hub Health
    const ispStats = useMemo(() => {
        let active = 0;
        let expiring = 0;
        let expired = 0;
        let totalBill = 0;

        internetVendors.forEach(v => {
            totalBill += Number(v.amount) || 0;
            const d = getDaysUntilDate(v.expiryDate);
            if (d < 0) expired++;
            else if (d <= 15) expiring++;
            else active++;
        });

        return {
            total: internetVendors.length,
            totalBill,
            active,
            expiring,
            expired,
            byHealth: [
                { name: 'Active', value: active, color: '#10B981' },
                { name: 'Expiring ≤15d', value: expiring, color: '#F59E0B' },
                { name: 'Expired', value: expired, color: '#EF4444' },
            ],
        };
    }, [internetVendors]);

    // 5. Operations Volume Comparison
    const operationsBarData = useMemo(
        () => [
            { name: 'Vendors', count: vendors.length, color: '#0EA5E9' },
            { name: 'Inward', count: challans.length, color: '#10B981' },
            { name: 'Outward', count: invoices.length, color: '#6366F1' },
            { name: 'POs', count: purchaseOrders.length, color: '#F59E0B' },
            { name: 'AMC', count: amcReminders.length, color: '#8B5CF6' },
            { name: 'Maint.', count: maintenanceTasks.length, color: '#EC4899' },
        ],
        [vendors.length, challans.length, invoices.length, purchaseOrders.length, amcReminders.length, maintenanceTasks.length]
    );

    const summaryTiles = [
        { label: 'Asset Master', value: assetStats.totalItems, sub: `${assetStats.totalQty} units · ${assetStats.lowStock} low stock`, icon: 'fas fa-boxes-stacked', tone: 'text-blue-600 bg-blue-50 dark:bg-blue-900/30', onClick: onOpenReportsTab },
        { label: 'Asset Sold Value', value: formatInr(assetStats.soldTotal), sub: `${assetStats.soldCount} sold items`, icon: 'fas fa-hand-holding-dollar', tone: 'text-purple-600 bg-purple-50 dark:bg-purple-900/30', onClick: onOpenReportsTab },
        { label: 'Staff Presence', value: attendanceStats.total, sub: `${attendanceStats.present}P · ${attendanceStats.late}L · ${attendanceStats.absent}A`, icon: 'fas fa-user-check', tone: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30', onClick: onOpenReportsTab },
        { label: 'Petty Cash Ledger', value: formatInr(pettyCashStats.totalAmt), sub: `${pettyCashStats.count} entries · ${formatInr(pettyCashStats.pendingAmt)} pending`, icon: 'fas fa-wallet', tone: 'text-amber-600 bg-amber-50 dark:bg-amber-900/30', onClick: onOpenReportsTab },
        { label: 'ISP / Network Hub', value: ispStats.total, sub: `${formatInr(ispStats.totalBill)} · ${ispStats.expired} expired`, icon: 'fas fa-wifi', tone: 'text-sky-600 bg-sky-50 dark:bg-sky-900/30', onClick: onOpenReportsTab },
        { label: 'AMC & Maintenance', value: amcReminders.length + maintenanceTasks.length, sub: `${amcReminders.length} AMC · ${maintenanceTasks.length} PM tasks`, icon: 'fas fa-shield-halved', tone: 'text-rose-600 bg-rose-50 dark:bg-rose-900/30', onClick: onOpenAmcTab },
    ];

    return (
        <div className="space-y-6 pt-2">
            {/* Section Divider Header */}
            <div className="rounded-2xl bg-gradient-to-r from-[#0B1F3A] to-[#173A63] px-6 py-4 text-white shadow-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                    <h3 className="text-lg font-black tracking-tight flex items-center gap-2">
                        <i className="fas fa-layer-group text-blue-300"></i>
                        Full Business & Operations Analytics
                    </h3>
                    <p className="text-xs text-slate-300">
                        Asset Master, Staff Presence, Petty Cash Ledger, ISP Network Hub, Material Flow, PO, Vendors & Maintenance — sab ek hi jagah!
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <button onClick={onOpenMaintenanceTab} className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold border border-white/15 transition">
                        Maintenance
                    </button>
                    <button onClick={onOpenReportsTab} className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold transition">
                        Export CSV / PDF
                    </button>
                </div>
            </div>

            {/* 6 Cross-Module Snapshot Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
                {summaryTiles.map(tile => (
                    <button
                        key={tile.label}
                        onClick={tile.onClick}
                        className="text-left bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 p-4 shadow-sm hover:shadow-md hover:border-blue-300 transition"
                    >
                        <div className={`w-9 h-9 rounded-xl ${tile.tone} flex items-center justify-center mb-2.5`}>
                            <i className={`${tile.icon} text-sm`}></i>
                        </div>
                        <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{tile.label}</p>
                        <p className="text-xl font-black text-slate-900 dark:text-white leading-tight mt-0.5 truncate">{tile.value}</p>
                        <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-1 truncate">{tile.sub}</p>
                    </button>
                ))}
            </div>

            {/* Row 1: Asset Master Analytics */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-5">
                    <DonutCard
                        title="Asset Master — By Status"
                        icon="fas fa-boxes-stacked"
                        centerValue={assetStats.totalItems}
                        centerLabel="Assets"
                        data={assetStats.byStatus}
                    />
                </div>
                <div className="lg:col-span-7 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-5">
                    <h4 className="text-sm font-black text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                        <i className="fas fa-cubes text-blue-600"></i>
                        Asset Master — Top Categories (Total Qty)
                    </h4>
                    <div className="h-52">
                        {assetStats.topCategories.length === 0 ? (
                            <div className="h-full flex items-center justify-center text-xs text-slate-400 font-semibold">No assets found</div>
                        ) : (
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={assetStats.topCategories} layout="vertical" margin={{ top: 0, right: 32, left: 10, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} />
                                    <YAxis dataKey="name" type="category" width={95} tick={{ fontSize: 11, fill: '#475569', fontWeight: 600 }} axisLine={false} tickLine={false} />
                                    <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                                    <Bar dataKey="count" fill="#2563EB" radius={[0, 6, 6, 0]} barSize={18}>
                                        <LabelList dataKey="count" position="right" style={{ fontSize: 11, fontWeight: 700, fill: '#334155' }} />
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        )}
                    </div>
                </div>
            </div>

            {/* Row 2: Staff Presence / Attendance Analytics */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-5">
                    <DonutCard
                        title="Staff Presence — Summary"
                        icon="fas fa-user-clock"
                        centerValue={attendanceStats.total}
                        centerLabel="Logs"
                        data={attendanceStats.byStatus}
                    />
                </div>
                <div className="lg:col-span-7 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-5">
                    <h4 className="text-sm font-black text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                        <i className="fas fa-calendar-check text-emerald-600"></i>
                        Staff Presence — Daily Trend
                    </h4>
                    <div className="h-52">
                        {attendanceStats.dailyTrend.length === 0 ? (
                            <div className="h-full flex items-center justify-center text-xs text-slate-400 font-semibold">No attendance logs in selected date range</div>
                        ) : (
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={attendanceStats.dailyTrend} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} />
                                    <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} />
                                    <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                                    <Legend wrapperStyle={{ fontSize: 11 }} />
                                    <Bar dataKey="present" name="Present" stackId="a" fill="#10B981" />
                                    <Bar dataKey="late" name="Late" stackId="a" fill="#F59E0B" />
                                    <Bar dataKey="absent" name="Absent" stackId="a" fill="#EF4444" radius={[4, 4, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        )}
                    </div>
                </div>
            </div>

            {/* Row 3: Petty Cash Ledger Analytics */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-5">
                    <DonutCard
                        title="Petty Cash Ledger — By Status"
                        icon="fas fa-wallet"
                        centerValue={formatInr(pettyCashStats.totalAmt)}
                        centerLabel="Total"
                        data={pettyCashStats.byStatus}
                    />
                </div>
                <div className="lg:col-span-7 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-5">
                    <h4 className="text-sm font-black text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                        <i className="fas fa-indian-rupee-sign text-amber-500"></i>
                        Petty Cash — Expense by Category (₹)
                    </h4>
                    <div className="h-52">
                        {pettyCashStats.byCategory.length === 0 ? (
                            <div className="h-full flex items-center justify-center text-xs text-slate-400 font-semibold">No petty cash entries in selected date range</div>
                        ) : (
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={pettyCashStats.byCategory} margin={{ top: 18, right: 10, left: -6, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#475569', fontWeight: 600 }} axisLine={false} tickLine={false} />
                                    <YAxis tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} />
                                    <Tooltip formatter={(val: any) => formatInr(Number(val))} contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                                    <Bar dataKey="amount" fill="#F59E0B" radius={[6, 6, 0, 0]} barSize={38}>
                                        <LabelList dataKey="amount" position="top" formatter={(v: any) => `₹${v}`} style={{ fontSize: 10, fontWeight: 700, fill: '#334155' }} />
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        )}
                    </div>
                </div>
            </div>

            {/* Row 4: ISP Network Hub + Material Flow / Vendors / POs / Maintenance */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-5">
                    <DonutCard
                        title="ISP / Network Hub — Health"
                        icon="fas fa-wifi"
                        centerValue={ispStats.total}
                        centerLabel="Lines"
                        data={ispStats.byHealth}
                    />
                </div>
                <div className="lg:col-span-7 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-5">
                    <h4 className="text-sm font-black text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                        <i className="fas fa-diagram-project text-purple-600"></i>
                        Vendors, Inward / Outward, PO, AMC & Maintenance
                    </h4>
                    <div className="h-52">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={operationsBarData} margin={{ top: 18, right: 10, left: -18, bottom: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569', fontWeight: 700 }} axisLine={false} tickLine={false} />
                                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} />
                                <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                                <Bar dataKey="count" radius={[6, 6, 0, 0]} barSize={40}>
                                    {operationsBarData.map((entry, idx) => (
                                        <Cell key={idx} fill={entry.color} />
                                    ))}
                                    <LabelList dataKey="count" position="top" style={{ fontSize: 11, fontWeight: 800, fill: '#1E293B' }} />
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default OperationsAnalyticsSection;
