import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import { AmcCategory, AmcWarrantyReminder, AppNotification } from '../../types';
import {
    AMC_CATEGORIES,
    buildAdminExpiryNotifications,
    buildAmcReminderMessage,
    getAmcCategoryMeta,
    getAmcStatus,
    getDaysUntilExpiry,
} from '../../utils/amcReminders';
import { getSmsUrl, getWhatsAppUrl } from '../../utils/messaging';

interface AmcWarrantyPanelProps {
    reminders: AmcWarrantyReminder[];
    setReminders: (val: AmcWarrantyReminder[] | ((prev: AmcWarrantyReminder[]) => AmcWarrantyReminder[])) => void;
    notifications?: AppNotification[];
    onNotifyAdmin?: (newNotifications: AppNotification[]) => void;
    branches?: string[];
}

const emptyForm = (): Omit<AmcWarrantyReminder, 'id' | 'createdAt'> => {
    const today = new Date();
    const nextYear = new Date(today);
    nextYear.setFullYear(today.getFullYear() + 1);
    return {
        category: AmcCategory.CCTV_AMC,
        title: '',
        quantity: 1,
        referenceId: '',
        branch: '',
        vendorName: '',
        vendorPhone: '',
        startDate: today.toISOString().split('T')[0],
        expiryDate: nextYear.toISOString().split('T')[0],
        remindDaysBefore: 30,
        cost: 0,
        notes: '',
    };
};

const AmcWarrantyPanel: React.FC<AmcWarrantyPanelProps> = ({
    reminders,
    setReminders,
    notifications = [],
    onNotifyAdmin,
    branches = [],
}) => {
    const [selectedCategory, setSelectedCategory] = useState<'all' | AmcCategory>('all');
    const [statusFilter, setStatusFilter] = useState<'all' | 'expired' | 'due' | 'healthy'>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [form, setForm] = useState<Omit<AmcWarrantyReminder, 'id' | 'createdAt'>>(emptyForm());
    const [isCustomCategory, setIsCustomCategory] = useState(false);
    const [customCategory, setCustomCategory] = useState('');
    const [alertToast, setAlertToast] = useState<string | null>(null);

    const showToast = (msg: string) => {
        setAlertToast(msg);
        setTimeout(() => setAlertToast(null), 3500);
    };

    const summary = useMemo(() => {
        let expired = 0;
        let critical = 0;
        let warning = 0;
        let healthy = 0;
        const byCategory: Record<string, { total: number; urgent: number; expired: number }> = {};
        AMC_CATEGORIES.forEach(c => {
            byCategory[c.value] = { total: 0, urgent: 0, expired: 0 };
        });

        reminders.forEach(item => {
            const st = getAmcStatus(item);
            if (st === 'expired') expired++;
            else if (st === 'critical') critical++;
            else if (st === 'warning') warning++;
            else healthy++;

            if (!byCategory[item.category]) byCategory[item.category] = { total: 0, urgent: 0, expired: 0 };
            byCategory[item.category].total++;
            if (st === 'expired') byCategory[item.category].expired++;
            if (st === 'critical' || st === 'warning') byCategory[item.category].urgent++;
        });

        return { expired, critical, warning, dueSoon: critical + warning, healthy, byCategory };
    }, [reminders]);

    const filteredReminders = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return [...reminders]
            .filter(item => {
                if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
                const st = getAmcStatus(item);
                if (statusFilter === 'expired' && st !== 'expired') return false;
                if (statusFilter === 'due' && st !== 'critical' && st !== 'warning') return false;
                if (statusFilter === 'healthy' && st !== 'healthy') return false;
                if (q) {
                    const hay = `${item.title} ${item.category} ${item.referenceId || ''} ${item.branch || ''} ${item.vendorName || ''}`.toLowerCase();
                    if (!hay.includes(q)) return false;
                }
                return true;
            })
            .sort((a, b) => getDaysUntilExpiry(a.expiryDate) - getDaysUntilExpiry(b.expiryDate));
    }, [reminders, selectedCategory, statusFilter, searchQuery]);

    const openAddModal = (presetCategory?: AmcCategory) => {
        setEditingId(null);
        setIsCustomCategory(false);
        setCustomCategory('');
        setForm({ ...emptyForm(), ...(presetCategory ? { category: presetCategory } : {}) });
        setIsModalOpen(true);
    };

    const openEditModal = (item: AmcWarrantyReminder) => {
        setEditingId(item.id);
        const isStandard = AMC_CATEGORIES.some(c => c.value === item.category);
        setIsCustomCategory(!isStandard);
        setCustomCategory(isStandard ? '' : String(item.category || ''));
        setForm({
            category: item.category,
            title: item.title,
            quantity: item.quantity || 1,
            referenceId: item.referenceId || '',
            branch: item.branch || '',
            vendorName: item.vendorName || '',
            vendorPhone: item.vendorPhone || '',
            startDate: item.startDate || '',
            expiryDate: item.expiryDate,
            remindDaysBefore: item.remindDaysBefore || 30,
            cost: item.cost || 0,
            notes: item.notes || '',
            lastRenewedDate: item.lastRenewedDate,
        });
        setIsModalOpen(true);
    };

    const handleSave = (e: React.FormEvent) => {
        e.preventDefault();
        const finalCategory = isCustomCategory ? customCategory.trim() : String(form.category);
        if (!finalCategory) {
            alert('Please enter a custom category name.');
            return;
        }
        if (!form.title.trim() || !form.expiryDate) {
            alert('Please enter an item title and expiry date.');
            return;
        }
        const payload = { ...form, category: finalCategory };
        const nowIso = new Date().toISOString();
        if (editingId) {
            setReminders(prev =>
                prev.map(r => (r.id === editingId ? { ...r, ...payload, updatedAt: nowIso } : r))
            );
            showToast('AMC / Warranty reminder updated.');
        } else {
            const newItem: AmcWarrantyReminder = {
                id: `AMC-${Date.now()}`,
                ...payload,
                createdAt: nowIso,
                updatedAt: nowIso,
            };
            setReminders(prev => [newItem, ...prev]);
            showToast('New AMC / Warranty reminder added.');
        }
        setIsModalOpen(false);
    };

    const handleDelete = (item: AmcWarrantyReminder) => {
        if (!confirm(`Delete "${item.title}" (${item.category})?`)) return;
        setReminders(prev => prev.filter(r => r.id !== item.id));
        showToast('Reminder removed.');
    };

    const handleRenewOneYear = (item: AmcWarrantyReminder) => {
        const current = new Date(`${item.expiryDate.slice(0, 10)}T00:00:00`);
        const base = Number.isNaN(current.getTime()) || current < new Date() ? new Date() : current;
        base.setFullYear(base.getFullYear() + 1);
        const newExpiry = base.toISOString().split('T')[0];
        if (!confirm(`Renew "${item.title}" for +1 year?\nNew Expiry Date: ${newExpiry}`)) return;
        setReminders(prev =>
            prev.map(r =>
                r.id === item.id
                    ? {
                          ...r,
                          lastRenewedDate: new Date().toISOString().split('T')[0],
                          expiryDate: newExpiry,
                          updatedAt: new Date().toISOString(),
                      }
                    : r
            )
        );
        showToast(`Renewed "${item.title}" until ${newExpiry}.`);
    };

    const handleNotifyAdminNow = () => {
        if (!onNotifyAdmin) return;
        const freshAlerts = buildAdminExpiryNotifications(reminders, notifications, true);
        if (freshAlerts.length === 0) {
            showToast('No expired or upcoming items inside reminder window.');
            return;
        }
        onNotifyAdmin(freshAlerts);
        showToast(`${freshAlerts.length} Admin notification(s) sent to the bell icon!`);
    };

    const handleExportExcel = () => {
        const rows = filteredReminders.map(r => ({
            Category: r.category,
            Title: r.title,
            Qty: r.quantity || 1,
            'Reference / Domain / Serial': r.referenceId || '',
            Branch: r.branch || '',
            Vendor: r.vendorName || '',
            'Vendor Phone': r.vendorPhone || '',
            'Start Date': r.startDate || '',
            'Expiry Date': r.expiryDate,
            'Days Left': getDaysUntilExpiry(r.expiryDate),
            Status: getAmcStatus(r).toUpperCase(),
            'Remind Before (Days)': r.remindDaysBefore || 30,
            'Cost (INR)': r.cost || 0,
            Notes: r.notes || '',
        }));
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'AMC & Warranty');
        XLSX.writeFile(wb, `Vistaran_AMC_Warranty_Report_${new Date().toISOString().split('T')[0]}.xlsx`);
    };

    const handleExportPdf = () => {
        const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
        const pageW = doc.internal.pageSize.getWidth();
        doc.setFillColor(11, 31, 58);
        doc.rect(0, 0, pageW, 56, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(16);
        doc.setFont('helvetica', 'bold');
        doc.text('VISTARAN HEALTH CARE SERVICES PVT LTD', 32, 26);
        doc.setFontSize(10);
        doc.setFont('helvetica', 'normal');
        doc.text(`AMC & Warranty Reminder Report  |  Generated: ${new Date().toLocaleString('en-IN')}`, 32, 43);

        let y = 80;
        doc.setFillColor(241, 245, 249);
        doc.rect(28, y - 14, pageW - 56, 22, 'F');
        doc.setTextColor(15, 23, 42);
        doc.setFontSize(8.5);
        doc.setFont('helvetica', 'bold');
        const cols = [
            { label: 'Item / Title', x: 34 },
            { label: 'Category', x: 185 },
            { label: 'Branch / Ref', x: 315 },
            { label: 'Vendor', x: 445 },
            { label: 'Expiry Date', x: 565 },
            { label: 'Status', x: 645 },
            { label: 'Cost (INR)', x: 745 },
        ];
        cols.forEach(c => doc.text(c.label, c.x, y));
        y += 18;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);

        filteredReminders.forEach((r, idx) => {
            if (y > doc.internal.pageSize.getHeight() - 40) {
                doc.addPage();
                y = 40;
            }
            if (idx % 2 === 1) {
                doc.setFillColor(248, 250, 252);
                doc.rect(28, y - 11, pageW - 56, 17, 'F');
            }
            const days = getDaysUntilExpiry(r.expiryDate);
            const statusText = days < 0 ? `Expired (${Math.abs(days)}d)` : days === 0 ? 'Today' : `${days}d left`;
            doc.text(String(r.title || '').slice(0, 24) + ((r.quantity || 1) > 1 ? ` (x${r.quantity})` : ''), 34, y);
            doc.text(String(r.category || '').slice(0, 24), 185, y);
            doc.text(String(r.branch || r.referenceId || '-').slice(0, 22), 315, y);
            doc.text(String(r.vendorName || '-').slice(0, 20), 445, y);
            doc.text(String(r.expiryDate || '-'), 565, y);
            doc.text(statusText, 645, y);
            doc.text(`Rs.${Number(r.cost || 0).toLocaleString('en-IN')}`, 745, y);
            y += 18;
        });

        doc.setFont('helvetica', 'bold');
        doc.text(`Total Records: ${filteredReminders.length}`, 34, y + 14);
        doc.save(`Vistaran_AMC_Warranty_Report_${new Date().toISOString().split('T')[0]}.pdf`);
    };

    const handleExportCsv = () => {
        const headers = ['Category', 'Title', 'Qty', 'Reference/Domain/Serial', 'Branch', 'Vendor', 'Vendor Phone', 'Start Date', 'Expiry Date', 'Days Left', 'Status', 'Remind Before (Days)', 'Cost (INR)', 'Notes'];
        const rows = filteredReminders.map(r => {
            const days = getDaysUntilExpiry(r.expiryDate);
            const st = getAmcStatus(r).toUpperCase();
            return [
                r.category,
                r.title,
                r.quantity || 1,
                r.referenceId || '',
                r.branch || '',
                r.vendorName || '',
                r.vendorPhone || '',
                r.startDate || '',
                r.expiryDate,
                days,
                st,
                r.remindDaysBefore || 30,
                r.cost || 0,
                r.notes || '',
            ]
                .map(v => `"${String(v).replace(/"/g, '""')}"`)
                .join(',');
        });
        const csv = [headers.join(','), ...rows].join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Vistaran_AMC_Warranty_Reminders_${new Date().toISOString().split('T')[0]}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    return (
        <div className="space-y-6">
            {alertToast && (
                <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-5 py-3 rounded-2xl shadow-2xl border border-white/10 flex items-center gap-3 text-sm font-semibold animate-in fade-in slide-in-from-bottom-4">
                    <i className="fas fa-bell text-amber-400"></i>
                    <span>{alertToast}</span>
                </div>
            )}

            {/* Admin Alert Strip */}
            <div className="rounded-2xl bg-gradient-to-r from-[#0B1F3A] via-[#102A4C] to-[#163A66] p-5 text-white shadow-lg flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div className="flex items-start gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center shrink-0">
                        <i className="fas fa-shield-halved text-xl text-blue-300"></i>
                    </div>
                    <div>
                        <h3 className="text-lg font-black tracking-tight flex items-center gap-2">
                            D. AMC & Warranty Reminder Hub
                            {(summary.expired > 0 || summary.dueSoon > 0) && (
                                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-500 text-white">
                                    {summary.expired + summary.dueSoon} Action Needed
                                </span>
                            )}
                        </h3>
                        <p className="text-xs text-slate-300 mt-0.5">
                            Expiry se pehle Admin notification bell me auto alert milega — CCTV AMC, Computers, Printers, Servers, Antivirus & Domain/SSL.
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                    {onNotifyAdmin && (
                        <button
                            onClick={handleNotifyAdminNow}
                            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-2 transition shadow-sm"
                        >
                            <i className="fas fa-bell"></i>
                            Notify Admin Now
                        </button>
                    )}
                    <button
                        onClick={handleExportExcel}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 transition shadow-sm"
                    >
                        <i className="fas fa-file-excel"></i>
                        Excel
                    </button>
                    <button
                        onClick={handleExportPdf}
                        className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs flex items-center gap-1.5 transition shadow-sm"
                    >
                        <i className="fas fa-file-pdf"></i>
                        PDF
                    </button>
                    <button
                        onClick={() => window.print()}
                        className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center gap-1.5 transition border border-white/15"
                    >
                        <i className="fas fa-print"></i>
                        Print
                    </button>
                    <button
                        onClick={handleExportCsv}
                        className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center gap-1.5 transition border border-white/15"
                    >
                        <i className="fas fa-file-csv"></i>
                        CSV
                    </button>
                    <button
                        onClick={() => openAddModal()}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-2 transition shadow-md"
                    >
                        <i className="fas fa-plus"></i>
                        Add Reminder
                    </button>
                </div>
            </div>

            {/* 6 Category Cards */}
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
                {AMC_CATEGORIES.map(cat => {
                    const stats = summary.byCategory[cat.value] || { total: 0, urgent: 0, expired: 0 };
                    const isSelected = selectedCategory === cat.value;
                    return (
                        <button
                            key={cat.value}
                            onClick={() => setSelectedCategory(prev => (prev === cat.value ? 'all' : cat.value))}
                            className={`text-left p-4 rounded-2xl bg-white dark:bg-slate-800 border transition-all hover:shadow-md ${
                                isSelected
                                    ? 'border-blue-500 ring-2 ring-blue-500/20 shadow-md'
                                    : 'border-slate-100 dark:border-slate-700'
                            }`}
                        >
                            <div className="flex items-center justify-between mb-3">
                                <div className={`w-10 h-10 rounded-xl ${cat.bg} flex items-center justify-center`}>
                                    <i className={`${cat.icon} ${cat.color} text-base`}></i>
                                </div>
                                {stats.expired > 0 ? (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
                                        {stats.expired} Exp
                                    </span>
                                ) : stats.urgent > 0 ? (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                                        {stats.urgent} Due
                                    </span>
                                ) : (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300">
                                        OK
                                    </span>
                                )}
                            </div>
                            <p className="text-2xl font-black text-slate-800 dark:text-white leading-none">{stats.total}</p>
                            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-1.5 leading-tight">{cat.value}</p>
                        </button>
                    );
                })}
            </div>

            {/* Filter Toolbar */}
            <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-100 dark:border-slate-700 shadow-sm flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                    {[
                        { key: 'all', label: `All (${reminders.length})`, active: 'bg-slate-900 text-white dark:bg-blue-600' },
                        { key: 'expired', label: `Expired (${summary.expired})`, active: 'bg-rose-600 text-white' },
                        { key: 'due', label: `Due Soon (${summary.dueSoon})`, active: 'bg-amber-500 text-white' },
                        { key: 'healthy', label: `Active / Safe (${summary.healthy})`, active: 'bg-emerald-600 text-white' },
                    ].map(f => (
                        <button
                            key={f.key}
                            onClick={() => setStatusFilter(f.key as any)}
                            className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition ${
                                statusFilter === f.key
                                    ? f.active
                                    : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600'
                            }`}
                        >
                            {f.label}
                        </button>
                    ))}
                    {selectedCategory !== 'all' && (
                        <button
                            onClick={() => setSelectedCategory('all')}
                            className="px-3 py-1.5 rounded-full text-xs font-bold bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-300 flex items-center gap-1.5"
                        >
                            {selectedCategory}
                            <i className="fas fa-times text-[10px]"></i>
                        </button>
                    )}
                </div>

                <div className="relative w-full md:w-72">
                    <i className="fas fa-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Search asset, domain, branch, vendor..."
                        className="w-full pl-9 pr-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-700/50 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-blue-500"
                    />
                </div>
            </div>

            {/* Table */}
            <div className="printable-area bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
                {filteredReminders.length === 0 ? (
                    <div className="py-16 px-6 text-center">
                        <div className="w-16 h-16 mx-auto rounded-2xl bg-slate-100 dark:bg-slate-700 flex items-center justify-center mb-4">
                            <i className="fas fa-calendar-check text-2xl text-slate-400"></i>
                        </div>
                        <h4 className="text-base font-black text-slate-800 dark:text-white">No AMC / Warranty reminders found</h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                            Add your CCTV AMC, Computer/Printer/Server warranties, Antivirus licenses, and Domain/SSL expiry dates to get automatic Admin alerts before expiry.
                        </p>
                        <button
                            onClick={() => openAddModal()}
                            className="mt-5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md inline-flex items-center gap-2 transition"
                        >
                            <i className="fas fa-plus"></i>
                            Add First Reminder
                        </button>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-[#0B1F3A] text-white text-[11px] font-bold uppercase tracking-wider">
                                    <th className="py-3.5 px-4">Item & Category</th>
                                    <th className="py-3.5 px-4">Branch / Ref</th>
                                    <th className="py-3.5 px-4">Vendor</th>
                                    <th className="py-3.5 px-4">Expiry Date</th>
                                    <th className="py-3.5 px-4 text-center">Status</th>
                                    <th className="py-3.5 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700 text-xs">
                                {filteredReminders.map(item => {
                                    const meta = getAmcCategoryMeta(item.category);
                                    const days = getDaysUntilExpiry(item.expiryDate);
                                    const status = getAmcStatus(item);
                                    const msg = buildAmcReminderMessage(item);

                                    const badgeClass =
                                        status === 'expired'
                                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                                            : status === 'critical'
                                              ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300'
                                              : status === 'warning'
                                                ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                                                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300';

                                    const badgeLabel =
                                        days < 0
                                            ? `Expired (${Math.abs(days)}d ago)`
                                            : days === 0
                                              ? 'Expires Today'
                                              : `${days} days left`;

                                    return (
                                        <tr key={item.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-700/40 transition">
                                            <td className="py-3.5 px-4">
                                                <div className="flex items-center gap-3">
                                                    <div className={`w-9 h-9 rounded-xl ${meta.bg} flex items-center justify-center shrink-0`}>
                                                        <i className={`${meta.icon} ${meta.color}`}></i>
                                                    </div>
                                                    <div>
                                                        <p className="font-bold text-slate-800 dark:text-white flex items-center gap-1.5 flex-wrap">
                                                            <span>{item.title}</span>
                                                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-[10px] font-black text-slate-600 dark:text-slate-300">
                                                                Qty: {item.quantity || 1}
                                                            </span>
                                                        </p>
                                                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.category}</p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="py-3.5 px-4">
                                                <p className="font-semibold text-slate-700 dark:text-slate-200">{item.branch || '—'}</p>
                                                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{item.referenceId || '—'}</p>
                                            </td>
                                            <td className="py-3.5 px-4">
                                                <p className="font-semibold text-slate-700 dark:text-slate-200">{item.vendorName || '—'}</p>
                                                {item.vendorPhone && (
                                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.vendorPhone}</p>
                                                )}
                                            </td>
                                            <td className="py-3.5 px-4">
                                                <p className="font-bold text-slate-800 dark:text-white">{item.expiryDate}</p>
                                                <p className="text-[10px] text-slate-400">Alert {item.remindDaysBefore || 30}d before</p>
                                            </td>
                                            <td className="py-3.5 px-4 text-center">
                                                <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold ${badgeClass}`}>
                                                    {badgeLabel}
                                                </span>
                                            </td>
                                            <td className="py-3.5 px-4">
                                                <div className="flex items-center justify-end gap-1.5">
                                                    <a
                                                        href={getWhatsAppUrl(item.vendorPhone, msg)}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        title="Send WhatsApp Reminder"
                                                        className="w-8 h-8 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 flex items-center justify-center transition"
                                                    >
                                                        <i className="fab fa-whatsapp"></i>
                                                    </a>
                                                    <a
                                                        href={getSmsUrl(item.vendorPhone, msg)}
                                                        title="Send SMS Reminder"
                                                        className="w-8 h-8 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-600 dark:bg-sky-900/30 dark:text-sky-400 flex items-center justify-center transition"
                                                    >
                                                        <i className="fas fa-sms"></i>
                                                    </a>
                                                    <button
                                                        onClick={() => handleRenewOneYear(item)}
                                                        title="Renew +1 Year"
                                                        className="w-8 h-8 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400 flex items-center justify-center transition"
                                                    >
                                                        <i className="fas fa-rotate"></i>
                                                    </button>
                                                    <button
                                                        onClick={() => openEditModal(item)}
                                                        title="Edit"
                                                        className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300 flex items-center justify-center transition"
                                                    >
                                                        <i className="fas fa-pen"></i>
                                                    </button>
                                                    <button
                                                        onClick={() => handleDelete(item)}
                                                        title="Delete"
                                                        className="w-8 h-8 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-900/30 dark:text-rose-400 flex items-center justify-center transition"
                                                    >
                                                        <i className="fas fa-trash"></i>
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Add / Edit Modal */}
            {isModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-800 w-full max-w-xl rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                        <div className="bg-[#0B1F3A] text-white px-6 py-4 flex items-center justify-between">
                            <div>
                                <h3 className="text-base font-black">{editingId ? 'Edit AMC / Warranty Reminder' : 'Add AMC / Warranty Reminder'}</h3>
                                <p className="text-[11px] text-slate-300">Admin gets notified automatically before the expiry date.</p>
                            </div>
                            <button onClick={() => setIsModalOpen(false)} className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center">
                                <i className="fas fa-times"></i>
                            </button>
                        </div>

                        <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Category *</label>
                                    <select
                                        value={isCustomCategory ? '__OTHER__' : form.category}
                                        onChange={e => {
                                            if (e.target.value === '__OTHER__') {
                                                setIsCustomCategory(true);
                                            } else {
                                                setIsCustomCategory(false);
                                                setForm({ ...form, category: e.target.value as AmcCategory });
                                            }
                                        }}
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    >
                                        {AMC_CATEGORIES.map(c => (
                                            <option key={c.value} value={c.value}>{c.value}</option>
                                        ))}
                                        <option value="__OTHER__">Other (Custom)</option>
                                    </select>
                                    {isCustomCategory && (
                                        <input
                                            type="text"
                                            required
                                            value={customCategory}
                                            onChange={e => setCustomCategory(e.target.value)}
                                            placeholder="Enter custom category (e.g., UPS AMC, Firewall)"
                                            className="mt-2 w-full p-2.5 text-sm rounded-xl border border-blue-300 dark:border-blue-500 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                        />
                                    )}
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Item / Title *</label>
                                    <input
                                        type="text"
                                        required
                                        value={form.title}
                                        onChange={e => setForm({ ...form, title: e.target.value })}
                                        placeholder="e.g., Head Office CCTV DVR"
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Quantity (QTY) *</label>
                                    <input
                                        type="number"
                                        min={1}
                                        required
                                        value={form.quantity || 1}
                                        onChange={e => setForm({ ...form, quantity: Math.max(1, Number(e.target.value) || 1) })}
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Serial / Asset Tag / Domain</label>
                                    <input
                                        type="text"
                                        value={form.referenceId}
                                        onChange={e => setForm({ ...form, referenceId: e.target.value })}
                                        placeholder="e.g., vistaran-help-desk.in"
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Branch / Location</label>
                                    <input
                                        type="text"
                                        list="amc-branch-list"
                                        value={form.branch}
                                        onChange={e => setForm({ ...form, branch: e.target.value })}
                                        placeholder="e.g., Head Office"
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                    <datalist id="amc-branch-list">
                                        {branches.map(b => (
                                            <option key={b} value={b} />
                                        ))}
                                    </datalist>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Vendor Name</label>
                                    <input
                                        type="text"
                                        value={form.vendorName}
                                        onChange={e => setForm({ ...form, vendorName: e.target.value })}
                                        placeholder="e.g., Hikvision Partner"
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Vendor Phone (WhatsApp/SMS)</label>
                                    <input
                                        type="text"
                                        value={form.vendorPhone}
                                        onChange={e => setForm({ ...form, vendorPhone: e.target.value })}
                                        placeholder="10-digit mobile"
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Start Date</label>
                                    <input
                                        type="date"
                                        value={form.startDate}
                                        onChange={e => setForm({ ...form, startDate: e.target.value })}
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Expiry Date *</label>
                                    <input
                                        type="date"
                                        required
                                        value={form.expiryDate}
                                        onChange={e => setForm({ ...form, expiryDate: e.target.value })}
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Notify Admin Before (Days)</label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={180}
                                        value={form.remindDaysBefore}
                                        onChange={e => setForm({ ...form, remindDaysBefore: Number(e.target.value) || 30 })}
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Renewal Cost (₹)</label>
                                    <input
                                        type="number"
                                        min={0}
                                        value={form.cost}
                                        onChange={e => setForm({ ...form, cost: Number(e.target.value) || 0 })}
                                        className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Notes</label>
                                <textarea
                                    rows={2}
                                    value={form.notes}
                                    onChange={e => setForm({ ...form, notes: e.target.value })}
                                    placeholder="Contract details, renewal login, remarks..."
                                    className="w-full p-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-600 dark:bg-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>
                            <div className="flex justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(false)}
                                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-md"
                                >
                                    {editingId ? 'Save Changes' : 'Add Reminder'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AmcWarrantyPanel;
