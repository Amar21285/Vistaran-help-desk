import React, { useMemo, useState } from 'react';
import {
    ResponsiveContainer,
    LineChart,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    PieChart,
    Pie,
    Cell,
    BarChart,
    Bar,
    LabelList,
    AreaChart,
    Area,
} from 'recharts';
import {
    AmcWarrantyReminder,
    AttendanceRecord,
    InternetVendor,
    InventoryItem,
    Invoice,
    MaintenanceTask,
    Priority,
    PurchaseOrder,
    ReceivingChallan,
    ReimbursementRequest,
    Technician,
    Ticket,
    TicketStatus,
    Vendor,
} from '../../types';
import { isSlaBreached } from '../../utils/sla';
import { AMC_CATEGORIES, getAmcStatus } from '../../utils/amcReminders';
import OperationsAnalyticsSection from './OperationsAnalyticsSection';

interface AnalyticsOverviewProps {
    tickets: Ticket[];
    technicians?: Technician[];
    departments: string[];
    inventory?: InventoryItem[];
    attendance?: AttendanceRecord[];
    reimbursements?: ReimbursementRequest[];
    internetVendors?: InternetVendor[];
    vendors?: Vendor[];
    challans?: ReceivingChallan[];
    invoices?: Invoice[];
    purchaseOrders?: PurchaseOrder[];
    amcReminders?: AmcWarrantyReminder[];
    maintenanceTasks?: MaintenanceTask[];
    onOpenAmcTab: () => void;
    onOpenMaintenanceTab?: () => void;
    onOpenReportsTab: () => void;
}

type RangePreset = '7' | '30' | 'all' | 'custom';

const Sparkline: React.FC<{ data: { v: number }[]; color: string; id: string }> = ({ data, color, id }) => (
    <div className="h-10 w-full -mx-1 mt-1">
        <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 4, right: 2, left: 2, bottom: 0 }}>
                <defs>
                    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={color} stopOpacity={0.28} />
                        <stop offset="95%" stopColor={color} stopOpacity={0.02} />
                    </linearGradient>
                </defs>
                <Area type="monotone" dataKey="v" stroke={color} strokeWidth={2} fill={`url(#${id})`} isAnimationActive={false} />
            </AreaChart>
        </ResponsiveContainer>
    </div>
);

const AnalyticsOverview: React.FC<AnalyticsOverviewProps> = ({
    tickets = [],
    technicians = [],
    departments = [],
    inventory = [],
    attendance = [],
    reimbursements = [],
    internetVendors = [],
    vendors = [],
    challans = [],
    invoices = [],
    purchaseOrders = [],
    amcReminders = [],
    maintenanceTasks = [],
    onOpenAmcTab,
    onOpenMaintenanceTab,
    onOpenReportsTab,
}) => {
    const [preset, setPreset] = useState<RangePreset>('30');
    const todayStr = new Date().toISOString().split('T')[0];
    const thirtyDaysAgo = (() => {
        const d = new Date();
        d.setDate(d.getDate() - 30);
        return d.toISOString().split('T')[0];
    })();
    const [customStart, setCustomStart] = useState(thirtyDaysAgo);
    const [customEnd, setCustomEnd] = useState(todayStr);
    const [showCustomPicker, setShowCustomPicker] = useState(false);

    const { startDate, endDate } = useMemo(() => {
        const end = new Date();
        end.setHours(23, 59, 59, 999);

        if (preset === 'all') {
            return { startDate: new Date(2000, 0, 1), endDate: end };
        }
        if (preset === 'custom') {
            const s = new Date(`${customStart}T00:00:00`);
            const e = new Date(`${customEnd}T23:59:59`);
            return { startDate: s, endDate: e };
        }
        const days = preset === '7' ? 6 : 29;
        const s = new Date();
        s.setDate(s.getDate() - days);
        s.setHours(0, 0, 0, 0);
        return { startDate: s, endDate: end };
    }, [preset, customStart, customEnd]);

    const filteredTickets = useMemo(
        () =>
            tickets.filter(t => {
                const created = new Date(t.dateCreated);
                return created >= startDate && created <= endDate;
            }),
        [tickets, startDate, endDate]
    );

    const kpis = useMemo(() => {
        const total = filteredTickets.length;
        const open = filteredTickets.filter(t => t.status === TicketStatus.OPEN).length;
        const inProgress = filteredTickets.filter(t => t.status === TicketStatus.IN_PROGRESS).length;
        const resolved = filteredTickets.filter(t => t.status === TicketStatus.RESOLVED).length;
        const overdue = filteredTickets.filter(t => t.status !== TicketStatus.RESOLVED && isSlaBreached(t)).length;

        const resolvedWithTime = filteredTickets.filter(t => t.status === TicketStatus.RESOLVED && t.dateResolved);
        const avgHours =
            resolvedWithTime.length > 0
                ? resolvedWithTime.reduce((sum, t) => {
                      const diffMs = new Date(t.dateResolved!).getTime() - new Date(t.dateCreated).getTime();
                      return sum + Math.max(0, diffMs / (1000 * 60 * 60));
                  }, 0) / resolvedWithTime.length
                : 0;

        // Build 8-bucket sparkline data from real tickets
        const makeSpark = (predicate: (t: Ticket) => boolean) => {
            const buckets = 8;
            const span = Math.max(1, endDate.getTime() - startDate.getTime());
            const effectiveStart =
                preset === 'all' && filteredTickets.length > 0
                    ? Math.min(...filteredTickets.map(t => new Date(t.dateCreated).getTime()))
                    : startDate.getTime();
            const effectiveSpan = preset === 'all' ? Math.max(1, endDate.getTime() - effectiveStart) : span;
            return Array.from({ length: buckets }, (_, i) => {
                const bStart = effectiveStart + (effectiveSpan * i) / buckets;
                const bEnd = effectiveStart + (effectiveSpan * (i + 1)) / buckets;
                const count = filteredTickets.filter(t => {
                    const ts = new Date(t.dateCreated).getTime();
                    return ts >= bStart && ts <= bEnd && predicate(t);
                }).length;
                return { v: count };
            });
        };

        return {
            total,
            open,
            inProgress,
            resolved,
            overdue,
            avgHours: avgHours > 0 ? avgHours.toFixed(1) : '0.0',
            sparks: {
                total: makeSpark(() => true),
                open: makeSpark(t => t.status === TicketStatus.OPEN),
                inProgress: makeSpark(t => t.status === TicketStatus.IN_PROGRESS),
                resolved: makeSpark(t => t.status === TicketStatus.RESOLVED),
                overdue: makeSpark(t => t.status !== TicketStatus.RESOLVED && isSlaBreached(t)),
                avg: makeSpark(t => t.status === TicketStatus.RESOLVED),
            },
        };
    }, [filteredTickets, startDate, endDate, preset]);

    // Ticket Volume Trend (Created vs Resolved)
    const trendData = useMemo(() => {
        const points = preset === '7' ? 7 : 10;
        const eTime = endDate.getTime();
        const sTime =
            preset === 'all' && filteredTickets.length > 0
                ? Math.min(...filteredTickets.map(t => new Date(t.dateCreated).getTime()))
                : startDate.getTime();
        const span = Math.max(86400000, eTime - sTime);
        const step = span / points;

        return Array.from({ length: points }, (_, i) => {
            const bStart = sTime + step * i;
            const bEnd = sTime + step * (i + 1);
            const labelDate = new Date(bEnd);
            const label = labelDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            const created = filteredTickets.filter(t => {
                const ts = new Date(t.dateCreated).getTime();
                return ts >= bStart && ts <= bEnd;
            }).length;
            const resolved = filteredTickets.filter(t => {
                if (!t.dateResolved) return false;
                const ts = new Date(t.dateResolved).getTime();
                return ts >= bStart && ts <= bEnd;
            }).length;
            return { label, created, resolved };
        });
    }, [filteredTickets, startDate, endDate, preset]);

    // Tickets by Status donut
    const statusData = useMemo(() => {
        const total = Math.max(1, kpis.total);
        return [
            { name: 'Open', value: kpis.open, pct: ((kpis.open / total) * 100).toFixed(1), color: '#2563EB' },
            { name: 'In Progress', value: kpis.inProgress, pct: ((kpis.inProgress / total) * 100).toFixed(1), color: '#F59E0B' },
            { name: 'Resolved', value: kpis.resolved, pct: ((kpis.resolved / total) * 100).toFixed(1), color: '#10B981' },
            { name: 'Overdue', value: kpis.overdue, pct: ((kpis.overdue / total) * 100).toFixed(1), color: '#EF4444' },
        ];
    }, [kpis]);

    // Department-wise Tickets
    const deptData = useMemo(() => {
        const allNames = Array.from(new Set([...departments, ...filteredTickets.map(t => t.department).filter(Boolean)]));
        return allNames
            .map(name => ({
                name,
                count: filteredTickets.filter(t => t.department === name).length,
            }))
            .filter(d => d.count > 0)
            .sort((a, b) => b.count - a.count)
            .slice(0, 6);
    }, [filteredTickets, departments]);

    // Priority Breakdown
    const priorityData = useMemo(() => {
        const map: { label: string; key: Priority; color: string }[] = [
            { label: 'Critical', key: Priority.URGENT, color: '#EF4444' },
            { label: 'High', key: Priority.HIGH, color: '#F59E0B' },
            { label: 'Medium', key: Priority.MEDIUM, color: '#2563EB' },
            { label: 'Low', key: Priority.LOW, color: '#10B981' },
        ];
        return map.map(item => ({
            name: item.label,
            count: filteredTickets.filter(t => t.priority === item.key).length,
            color: item.color,
        }));
    }, [filteredTickets]);

    // Technician Performance
    const techPerf = useMemo(() => {
        const techList = technicians.map(tech => {
            const assigned = filteredTickets.filter(t => t.assignedTechId === tech.id);
            const resolved = assigned.filter(t => t.status === TicketStatus.RESOLVED);
            const withTime = resolved.filter(t => t.dateResolved);
            const avgHrs =
                withTime.length > 0
                    ? withTime.reduce((sum, t) => sum + Math.max(0, (new Date(t.dateResolved!).getTime() - new Date(t.dateCreated).getTime()) / 3600000), 0) /
                      withTime.length
                    : 0;
            const withinSla = assigned.filter(t => !isSlaBreached(t)).length;
            const slaPct = assigned.length > 0 ? Math.round((withinSla / assigned.length) * 100) : 100;
            return {
                id: tech.id,
                name: tech.name,
                assigned: assigned.length,
                resolved: resolved.length,
                avgTime: withTime.length > 0 ? `${avgHrs.toFixed(1)} hrs` : '—',
                slaPct,
            };
        });
        return techList.sort((a, b) => b.assigned - a.assigned).slice(0, 6);
    }, [technicians, filteredTickets]);

    // AMC & Warranty Summary Strip
    const amcSummary = useMemo(() => {
        let expired = 0;
        let dueSoon = 0;
        amcReminders.forEach(r => {
            const st = getAmcStatus(r);
            if (st === 'expired') expired++;
            if (st === 'critical' || st === 'warning') dueSoon++;
        });
        return { total: amcReminders.length, expired, dueSoon };
    }, [amcReminders]);

    const kpiCards = [
        {
            label: 'Total Tickets',
            value: kpis.total.toLocaleString('en-IN'),
            sub: `${tickets.length} All-Time`,
            subColor: 'text-emerald-600',
            icon: 'fas fa-ticket',
            iconBg: 'bg-blue-100 text-blue-600 dark:bg-blue-900/40 dark:text-blue-400',
            sparkColor: '#2563EB',
            spark: kpis.sparks.total,
        },
        {
            label: 'Open Tickets',
            value: kpis.open.toLocaleString('en-IN'),
            sub: kpis.total ? `${Math.round((kpis.open / kpis.total) * 100)}% of total` : '0%',
            subColor: 'text-amber-600',
            icon: 'fas fa-exclamation',
            iconBg: 'bg-amber-100 text-amber-600 dark:bg-amber-900/40 dark:text-amber-400',
            sparkColor: '#F59E0B',
            spark: kpis.sparks.open,
        },
        {
            label: 'In Progress',
            value: kpis.inProgress.toLocaleString('en-IN'),
            sub: kpis.total ? `${Math.round((kpis.inProgress / kpis.total) * 100)}% active` : '0%',
            subColor: 'text-blue-600',
            icon: 'fas fa-clock',
            iconBg: 'bg-sky-100 text-sky-600 dark:bg-sky-900/40 dark:text-sky-400',
            sparkColor: '#0EA5E9',
            spark: kpis.sparks.inProgress,
        },
        {
            label: 'Resolved Tickets',
            value: kpis.resolved.toLocaleString('en-IN'),
            sub: kpis.total ? `${Math.round((kpis.resolved / kpis.total) * 100)}% rate` : '0%',
            subColor: 'text-emerald-600',
            icon: 'fas fa-check',
            iconBg: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-400',
            sparkColor: '#10B981',
            spark: kpis.sparks.resolved,
        },
        {
            label: 'Overdue Tickets',
            value: kpis.overdue.toLocaleString('en-IN'),
            sub: 'SLA Breached',
            subColor: 'text-rose-600',
            icon: 'fas fa-triangle-exclamation',
            iconBg: 'bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-400',
            sparkColor: '#EF4444',
            spark: kpis.sparks.overdue,
        },
        {
            label: 'Avg. Resolution Time',
            value: `${kpis.avgHours} hrs`,
            sub: 'Across resolved',
            subColor: 'text-purple-600',
            icon: 'fas fa-hourglass-half',
            iconBg: 'bg-purple-100 text-purple-600 dark:bg-purple-900/40 dark:text-purple-400',
            sparkColor: '#8B5CF6',
            spark: kpis.sparks.avg,
        },
    ];

    return (
        <div className="space-y-6">
            {/* Dark Navy Hero Banner (Matching Reference Screenshot) */}
            <div className="rounded-2xl bg-gradient-to-r from-[#081A33] via-[#0D2547] to-[#13335E] px-6 py-5 text-white shadow-xl flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 relative overflow-hidden">
                <div className="flex items-center gap-4 z-10">
                    <div className="w-12 h-12 rounded-2xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center shrink-0">
                        <i className="fas fa-chart-simple text-2xl text-blue-400"></i>
                    </div>
                    <div>
                        <h2 className="text-2xl font-black tracking-tight">Analytics Center</h2>
                        <p className="text-xs text-slate-300 font-medium">IT Service Management Insights & Performance</p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 z-10">
                    {[
                        { key: '7', label: 'Last 7 Days' },
                        { key: '30', label: 'Last 30 Days' },
                        { key: 'all', label: 'All Time' },
                    ].map(opt => (
                        <button
                            key={opt.key}
                            onClick={() => {
                                setPreset(opt.key as RangePreset);
                                setShowCustomPicker(false);
                            }}
                            className={`px-4 py-1.5 rounded-full text-xs font-bold transition ${
                                preset === opt.key
                                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                                    : 'bg-white/10 hover:bg-white/20 text-slate-200 border border-white/10'
                            }`}
                        >
                            {opt.label}
                        </button>
                    ))}
                    <div className="relative">
                        <button
                            onClick={() => {
                                setPreset('custom');
                                setShowCustomPicker(prev => !prev);
                            }}
                            className={`px-4 py-1.5 rounded-full text-xs font-bold transition flex items-center gap-2 border ${
                                preset === 'custom'
                                    ? 'bg-blue-600 text-white border-blue-500'
                                    : 'bg-white/10 hover:bg-white/20 text-slate-200 border-white/15'
                            }`}
                        >
                            <i className="fas fa-calendar-days text-[11px]"></i>
                            Custom Date
                            <i className="fas fa-chevron-down text-[9px]"></i>
                        </button>
                        {showCustomPicker && (
                            <div className="absolute right-0 mt-2 p-3 rounded-xl bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 shadow-2xl border border-slate-200 dark:border-slate-700 z-30 flex flex-col gap-2 w-60">
                                <label className="text-[10px] font-bold uppercase text-slate-500">From</label>
                                <input
                                    type="date"
                                    value={customStart}
                                    onChange={e => setCustomStart(e.target.value)}
                                    className="p-1.5 text-xs rounded-lg border dark:bg-slate-700 dark:border-slate-600"
                                />
                                <label className="text-[10px] font-bold uppercase text-slate-500">To</label>
                                <input
                                    type="date"
                                    value={customEnd}
                                    onChange={e => setCustomEnd(e.target.value)}
                                    className="p-1.5 text-xs rounded-lg border dark:bg-slate-700 dark:border-slate-600"
                                />
                                <button
                                    onClick={() => setShowCustomPicker(false)}
                                    className="mt-1 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold"
                                >
                                    Apply Range
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* 6 KPI Cards Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
                {kpiCards.map(card => (
                    <div
                        key={card.label}
                        className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm pt-4 px-4 pb-1 flex flex-col justify-between overflow-hidden hover:shadow-md transition"
                    >
                        <div className="flex items-start gap-3">
                            <div className={`w-9 h-9 rounded-full ${card.iconBg} flex items-center justify-center shrink-0 mt-0.5`}>
                                <i className={`${card.icon} text-sm`}></i>
                            </div>
                            <div className="min-w-0">
                                <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">{card.label}</p>
                                <p className="text-2xl font-black text-slate-900 dark:text-white leading-tight mt-0.5">{card.value}</p>
                                <p className={`text-[10px] font-bold ${card.subColor} mt-0.5`}>{card.sub}</p>
                            </div>
                        </div>
                        <Sparkline data={card.spark} color={card.sparkColor} id={`spark-${card.label.replace(/\W+/g, '')}`} />
                    </div>
                ))}
            </div>

            {/* Middle 3-Column Charts */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Ticket Volume Trend */}
                <div className="lg:col-span-5 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-5">
                    <div className="flex items-center justify-between mb-4">
                        <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                            <i className="fas fa-chart-line text-blue-600"></i>
                            Ticket Volume Trend
                        </h3>
                        <div className="flex items-center gap-3 text-[11px] font-bold text-slate-500">
                            <span className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-blue-600"></span>Created
                            </span>
                            <span className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>Resolved
                            </span>
                        </div>
                    </div>
                    <div className="h-60">
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={trendData} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} />
                                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} />
                                <Tooltip contentStyle={{ borderRadius: 12, border: 'none', boxShadow: '0 10px 25px rgba(0,0,0,0.12)', fontSize: 12 }} />
                                <Line type="monotone" dataKey="created" stroke="#2563EB" strokeWidth={2.5} dot={{ r: 3.5, fill: '#2563EB' }} activeDot={{ r: 5 }} />
                                <Line type="monotone" dataKey="resolved" stroke="#10B981" strokeWidth={2.5} dot={{ r: 3.5, fill: '#10B981' }} activeDot={{ r: 5 }} />
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                {/* Tickets by Status Donut */}
                <div className="lg:col-span-4 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-5">
                    <h3 className="text-sm font-black text-slate-800 dark:text-white mb-4">Tickets by Status</h3>
                    <div className="flex items-center justify-between gap-2 h-60">
                        <div className="w-1/2 h-full relative">
                            <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                    <Pie
                                        data={kpis.total > 0 ? statusData : [{ name: 'No Tickets', value: 1, color: '#E2E8F0' }]}
                                        dataKey="value"
                                        innerRadius="62%"
                                        outerRadius="88%"
                                        paddingAngle={kpis.total > 0 ? 2 : 0}
                                        stroke="none"
                                    >
                                        {(kpis.total > 0 ? statusData : [{ name: 'No Tickets', value: 1, color: '#E2E8F0' }]).map((entry, idx) => (
                                            <Cell key={idx} fill={entry.color} />
                                        ))}
                                    </Pie>
                                    <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                                </PieChart>
                            </ResponsiveContainer>
                            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                                <span className="text-2xl font-black text-slate-900 dark:text-white leading-none">{kpis.total}</span>
                                <span className="text-[11px] font-bold text-slate-400 mt-1">Total</span>
                            </div>
                        </div>
                        <div className="w-1/2 space-y-3 pl-2">
                            {statusData.map(item => (
                                <div key={item.name} className="flex items-start gap-2">
                                    <span className="w-2.5 h-2.5 rounded-full mt-1 shrink-0" style={{ backgroundColor: item.color }}></span>
                                    <div className="text-xs leading-tight">
                                        <p className="font-bold text-slate-700 dark:text-slate-200">{item.name}</p>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold">
                                            {item.value} ({item.pct}%)
                                        </p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>

                {/* Department-wise Tickets */}
                <div className="lg:col-span-3 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-5">
                    <h3 className="text-sm font-black text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                        <i className="fas fa-building text-slate-500"></i>
                        Department-wise
                    </h3>
                    <div className="h-60">
                        {deptData.length === 0 ? (
                            <div className="h-full flex items-center justify-center text-xs text-slate-400 font-semibold">No department tickets yet</div>
                        ) : (
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={deptData} layout="vertical" margin={{ top: 0, right: 28, left: 0, bottom: 0 }}>
                                    <XAxis type="number" hide />
                                    <YAxis dataKey="name" type="category" width={68} tick={{ fontSize: 11, fill: '#475569', fontWeight: 600 }} axisLine={false} tickLine={false} />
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

            {/* Bottom 2-Column Section */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Priority Breakdown */}
                <div className="lg:col-span-5 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-5">
                    <h3 className="text-sm font-black text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                        <i className="fas fa-star text-blue-600"></i>
                        Priority Breakdown
                    </h3>
                    <div className="h-56">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={priorityData} margin={{ top: 20, right: 10, left: -18, bottom: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569', fontWeight: 700 }} axisLine={false} tickLine={false} />
                                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} />
                                <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                                <Bar dataKey="count" radius={[6, 6, 0, 0]} barSize={46}>
                                    {priorityData.map((entry, idx) => (
                                        <Cell key={idx} fill={entry.color} />
                                    ))}
                                    <LabelList dataKey="count" position="top" style={{ fontSize: 12, fontWeight: 800, fill: '#1E293B' }} />
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                {/* Technician Performance Table */}
                <div className="lg:col-span-7 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-5 flex flex-col">
                    <h3 className="text-sm font-black text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                        <i className="fas fa-users-gear text-blue-600"></i>
                        Technician Performance
                    </h3>
                    <div className="overflow-x-auto rounded-xl border border-slate-100 dark:border-slate-700 flex-1">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-[#0B1F3A] text-white text-[11px] font-bold uppercase tracking-wider">
                                    <th className="py-2.5 px-4">Technician</th>
                                    <th className="py-2.5 px-3 text-center">Assigned</th>
                                    <th className="py-2.5 px-3 text-center">Resolved</th>
                                    <th className="py-2.5 px-3 text-center">Avg. Time</th>
                                    <th className="py-2.5 px-4 text-center">SLA %</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700 text-xs">
                                {techPerf.length === 0 ? (
                                    <tr>
                                        <td colSpan={5} className="py-10 text-center text-slate-400 font-semibold">
                                            No technician activity in this date range.
                                        </td>
                                    </tr>
                                ) : (
                                    techPerf.map(tech => {
                                        const slaClass =
                                            tech.slaPct >= 90
                                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                                                : tech.slaPct >= 75
                                                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                                                  : 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300';
                                        return (
                                            <tr key={tech.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/40 transition">
                                                <td className="py-2.5 px-4 font-bold text-slate-800 dark:text-white flex items-center gap-2.5">
                                                    <span className="w-7 h-7 rounded-full bg-blue-100 text-blue-600 dark:bg-blue-900/40 dark:text-blue-300 flex items-center justify-center text-[11px]">
                                                        <i className="fas fa-user"></i>
                                                    </span>
                                                    {tech.name}
                                                </td>
                                                <td className="py-2.5 px-3 text-center font-bold text-slate-700 dark:text-slate-200">{tech.assigned}</td>
                                                <td className="py-2.5 px-3 text-center font-bold text-slate-700 dark:text-slate-200">{tech.resolved}</td>
                                                <td className="py-2.5 px-3 text-center font-semibold text-slate-500 dark:text-slate-400">{tech.avgTime}</td>
                                                <td className="py-2.5 px-4 text-center">
                                                    <span className={`inline-block px-3 py-0.5 rounded-full font-black text-[11px] ${slaClass}`}>
                                                        {tech.slaPct}%
                                                    </span>
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {/* D. AMC & Warranty Reminder Preview Strip */}
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                    <div>
                        <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                            <i className="fas fa-bell text-amber-500"></i>
                            D. AMC & Warranty Reminder Overview
                            {(amcSummary.expired > 0 || amcSummary.dueSoon > 0) && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-700">
                                    {amcSummary.expired} Expired · {amcSummary.dueSoon} Due Soon
                                </span>
                            )}
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Expiry se pehle Admin ko notification bell par automatic alert milta hai.
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={onOpenReportsTab}
                            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-bold transition"
                        >
                            Detailed Reports (CSV/PDF)
                        </button>
                        <button
                            onClick={onOpenAmcTab}
                            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-sm transition flex items-center gap-1.5"
                        >
                            Manage AMC & Warranties
                            <i className="fas fa-arrow-right text-[10px]"></i>
                        </button>
                    </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {AMC_CATEGORIES.map(cat => {
                        const items = amcReminders.filter(r => r.category === cat.value);
                        const urgent = items.filter(r => {
                            const s = getAmcStatus(r);
                            return s === 'expired' || s === 'critical' || s === 'warning';
                        }).length;
                        return (
                            <button
                                key={cat.value}
                                onClick={onOpenAmcTab}
                                className="p-3 rounded-xl border border-slate-100 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-700/30 hover:border-blue-300 transition text-left"
                            >
                                <div className="flex items-center justify-between mb-1.5">
                                    <i className={`${cat.icon} ${cat.color} text-sm`}></i>
                                    <span className={`text-[10px] font-black ${urgent > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                                        {urgent > 0 ? `${urgent} Alert` : 'Safe'}
                                    </span>
                                </div>
                                <p className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">{cat.shortLabel}</p>
                                <p className="text-[10px] text-slate-400 font-semibold">{items.length} tracked</p>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Full Business & Operations Analytics (Asset Master, Attendance, Petty Cash, ISP, Material Flow, PO, Vendors, Maintenance) */}
            <OperationsAnalyticsSection
                inventory={inventory}
                attendance={attendance}
                reimbursements={reimbursements}
                internetVendors={internetVendors}
                vendors={vendors}
                challans={challans}
                invoices={invoices}
                purchaseOrders={purchaseOrders}
                amcReminders={amcReminders}
                maintenanceTasks={maintenanceTasks}
                startDate={startDate}
                endDate={endDate}
                onOpenReportsTab={onOpenReportsTab}
                onOpenAmcTab={onOpenAmcTab}
                onOpenMaintenanceTab={onOpenMaintenanceTab || onOpenAmcTab}
            />
        </div>
    );
};

export default AnalyticsOverview;
