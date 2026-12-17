
import React, { useState, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
// @ts-ignore
import html2pdf from 'html2pdf.js';
import { InternetVendor, Role, InventoryItem } from '../types';
import { useAuth } from '../hooks/useAuth';
import { useSettings } from '../hooks/useSettings';
import { logUserAction } from '../utils/auditLogger';
import { buildIspAlertMessage, buildIspBatchAlertMessage, getSmsUrl, getWhatsAppUrl } from '../utils/messaging';
import { formatEntryDateTime, formatLongDateTime } from '../utils/formatters';
import Logo from './icons/Logo';

interface InternetVendorManagementProps {
    inventory?: InventoryItem[];
    vendors?: InternetVendor[];
    setVendors?: React.Dispatch<React.SetStateAction<InternetVendor[]>>;
}

import { INTERNET_VENDORS } from '../constants';

const InternetVendorManagement: React.FC<InternetVendorManagementProps> = ({ inventory = [], vendors = [], setVendors = () => {} }) => {
    const { user, realUser } = useAuth();
    const { companyDetails } = useSettings();
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingVendor, setEditingVendor] = useState<InternetVendor | null>(null);
    const [viewingVendor, setViewingVendor] = useState<InternetVendor | 'ALL' | null>(null);
    const [selectedTemplate, setSelectedTemplate] = useState<'classic' | 'executive'>('classic');
    const [isGeneratingPDF, setIsGeneratingPDF] = useState(false);
    const printableRef = useRef<HTMLDivElement>(null);

    const isAdmin = realUser?.role === Role.ADMIN || user?.role === Role.ADMIN;

    const getStatus = (expiryDate: string) => {
        const today = new Date(); today.setHours(0,0,0,0);
        const exp = new Date(expiryDate); exp.setHours(0,0,0,0);
        const diffDays = Math.ceil((exp.getTime() - today.getTime()) / (1000 * 3600 * 24));
        if (diffDays < 0) return { label: 'EXPIRED', color: 'bg-red-100 text-red-700', type: 'critical' };
        if (diffDays <= 30) return { label: 'EXPIRING SOON', color: 'bg-amber-100 text-amber-700', type: 'warning' };
        return { label: 'ACTIVE', color: 'bg-emerald-100 text-emerald-700', type: 'safe' };
    };

    const alerts = useMemo(() => {
        const expired = vendors.filter(v => getStatus(v.expiryDate).type === 'critical');
        const expiring = vendors.filter(v => getStatus(v.expiryDate).type === 'warning');
        const lowStock = inventory.filter(i => i.quantity <= i.minStock);
        return { expired, expiring, lowStock };
    }, [vendors, inventory]);

    const handleSave = (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        const nowIso = new Date().toISOString();
        const data = {
            name: formData.get('name') as string,
            planName: formData.get('plan') as string,
            amount: parseFloat(formData.get('amount') as string),
            billingCycle: formData.get('billingCycle') as string,
            startDate: formData.get('start') as string,
            expiryDate: formData.get('expiry') as string,
            customerID: formData.get('cid') as string,
        };

        if (editingVendor) {
            setVendors(prev => prev.map(v => v.id === editingVendor.id ? {
                ...v,
                ...data,
                createdAt: v.createdAt || nowIso,
                lastUpdated: nowIso
            } : v));
            logUserAction(realUser || user, `Updated ISP connection: ${data.name}`);
        } else {
            const newVendor: InternetVendor = {
                id: `IV-${Date.now()}`,
                ...data,
                createdAt: nowIso,
                lastUpdated: nowIso
            };
            setVendors(prev => [newVendor, ...prev]);
            logUserAction(realUser || user, `Onboarded new ISP: ${data.name}`);
        }
        setIsModalOpen(false);
    };

    const exportCSV = () => {
        const headers = ["ISP Corporate Name", "Plan Designation", "Cycle Rate", "Customer ID / Account No", "Expiration Date", "Entry Date & Time", "Last Updated"];
        const rows = vendors.map(v => [
            v.name,
            v.planName,
            v.amount.toString(),
            v.customerID || 'N/A',
            v.expiryDate,
            v.createdAt ? formatEntryDateTime(v.createdAt) : 'N/A',
            v.lastUpdated ? formatEntryDateTime(v.lastUpdated) : 'N/A'
        ]);
        const csvContent = [headers.join(","), ...rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(","))].join("\n");
        const blob = new Blob(["\ufeff" + csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `Vistaran_Network_Registry.csv`;
        link.click();
    };

    const exportExcel = (targetList: InternetVendor[] = vendors, filenamePrefix = 'Vistaran_Network_Challan') => {
        const rows = targetList.map((v, idx) => ({
            'S/N': idx + 1,
            'Challan / ISP ID': v.id,
            'ISP Corporate Name': v.name,
            'Plan Designation': v.planName,
            'Billing Cycle': v.billingCycle,
            'Cycle Rate (INR)': v.amount,
            'Customer ID / Account No': v.customerID || 'N/A',
            'Effective From': v.startDate,
            'Expiration Date': v.expiryDate,
            'Status': getStatus(v.expiryDate).label,
            'Entry Date & Time': v.createdAt ? formatEntryDateTime(v.createdAt) : 'N/A',
            'Last Updated': v.lastUpdated ? formatEntryDateTime(v.lastUpdated) : 'N/A'
        }));
        const worksheet = XLSX.utils.json_to_sheet(rows);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'ISP_Network_Challan');
        XLSX.writeFile(workbook, `${filenamePrefix}_${new Date().toISOString().split('T')[0]}.xlsx`);
    };

    const handleDownloadChallanPDF = async () => {
        if (!printableRef.current || !viewingVendor) return;
        setIsGeneratingPDF(true);
        try {
            const filenameId = viewingVendor === 'ALL' ? 'Master_Challan' : viewingVendor.id;
            const opt = {
                margin: 10,
                filename: `Network-Challan-${filenameId}.pdf`,
                image: { type: 'jpeg' as const, quality: 0.98 },
                html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false },
                jsPDF: { unit: 'mm' as const, format: 'a4', orientation: 'portrait' as const },
                pagebreak: { mode: 'css', avoid: 'tr' }
            };
            await html2pdf().set(opt).from(printableRef.current).save();
        } catch (error) {
            console.error('PDF Generation Error:', error);
            alert('Failed to generate PDF. Please try Print instead.');
        } finally {
            setIsGeneratingPDF(false);
        }
    };

    const handleDelete = (id: string) => {
        if (!window.confirm("Remove this provider record?")) return;
        setVendors(prev => prev.filter(v => v.id !== id));
        logUserAction(realUser || user, `Deleted ISP record: ${id}`);
    };

    return (
        <div className="space-y-8">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center no-print gap-4">
                <div>
                    <h3 className="text-2xl font-black uppercase text-slate-800 dark:text-white tracking-tighter">Network Procurement Hub</h3>
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mt-1">ISP Lifecycle & Subscription Control</p>
                </div>
                <div className="flex flex-wrap gap-2 w-full md:w-auto">
                    <button onClick={() => exportExcel()} className="bg-emerald-600 text-white font-black px-5 py-3 rounded-2xl shadow-xl hover:bg-emerald-700 transition text-[10px] uppercase tracking-widest flex items-center justify-center gap-2">
                        <i className="fas fa-file-excel"></i> Excel
                    </button>
                    {isAdmin && (
                        <button onClick={exportCSV} className="bg-teal-600 text-white font-black px-5 py-3 rounded-2xl shadow-xl hover:bg-teal-700 transition text-[10px] uppercase tracking-widest flex items-center justify-center gap-2">
                            <i className="fas fa-file-csv"></i> CSV
                        </button>
                    )}
                    <button onClick={() => setViewingVendor('ALL')} disabled={vendors.length === 0} className="bg-rose-600 text-white font-black px-5 py-3 rounded-2xl shadow-xl hover:bg-rose-700 transition text-[10px] uppercase tracking-widest flex items-center justify-center gap-2 disabled:opacity-40">
                        <i className="fas fa-file-pdf"></i> Challan PDF / Print
                    </button>
                    <button onClick={() => { setEditingVendor(null); setIsModalOpen(true); }} className="bg-primary text-white font-black px-6 py-3 rounded-2xl shadow-xl hover:bg-primary-hover transition text-[10px] uppercase tracking-widest flex items-center justify-center gap-2">
                        <i className="fas fa-plus"></i> Register New ISP
                    </button>
                </div>
            </div>

            {/* ALERTS CONSOLE */}
            {(alerts.expired.length > 0 || alerts.expiring.length > 0 || alerts.lowStock.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 animate-in slide-in-from-top-4 duration-500">
                    {alerts.expired.length > 0 && (
                        <div className="bg-rose-50 dark:bg-rose-900/20 border-2 border-rose-500/30 p-5 rounded-[28px] flex items-center justify-between gap-3 shadow-lg shadow-rose-500/5">
                            <div className="flex items-center gap-4">
                                <div className="w-12 h-12 rounded-2xl bg-rose-500 text-white flex items-center justify-center shrink-0 animate-pulse">
                                    <i className="fas fa-exclamation-circle text-xl"></i>
                                </div>
                                <div>
                                    <p className="text-[9px] font-black text-rose-500 uppercase tracking-widest">Critical Alert</p>
                                    <h4 className="text-sm font-black text-slate-800 dark:text-white leading-none mt-1">{alerts.expired.length} ISP EXPIRED</h4>
                                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 uppercase font-bold">Renew immediately to prevent downtime.</p>
                                </div>
                            </div>
                            <div className="flex flex-col gap-1.5 shrink-0">
                                <a
                                    href={getWhatsAppUrl(undefined, buildIspBatchAlertMessage(alerts.expired, 'Vistaran EXPIRED ISP Connections'))}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 transition text-[9px] font-black uppercase tracking-wider flex items-center gap-1"
                                    title="Share Expired ISPs on WhatsApp"
                                >
                                    <i className="fab fa-whatsapp"></i> Alert
                                </a>
                                <a
                                    href={getSmsUrl(undefined, buildIspBatchAlertMessage(alerts.expired, 'Vistaran EXPIRED ISP Connections'))}
                                    className="px-3 py-1.5 rounded-xl bg-sky-600 text-white hover:bg-sky-700 transition text-[9px] font-black uppercase tracking-wider flex items-center gap-1"
                                    title="Send Expired ISPs via SMS"
                                >
                                    <i className="fas fa-comment-sms"></i> SMS
                                </a>
                            </div>
                        </div>
                    )}
                    {alerts.expiring.length > 0 && (
                        <div className="bg-amber-50 dark:bg-amber-900/20 border-2 border-amber-500/30 p-5 rounded-[28px] flex items-center justify-between gap-3 shadow-lg shadow-amber-500/5">
                            <div className="flex items-center gap-4">
                                <div className="w-12 h-12 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                                    <i className="fas fa-clock text-xl"></i>
                                </div>
                                <div>
                                    <p className="text-[9px] font-black text-amber-600 uppercase tracking-widest">Renewal Warning</p>
                                    <h4 className="text-sm font-black text-slate-800 dark:text-white leading-none mt-1">{alerts.expiring.length} Expiring Soon</h4>
                                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 uppercase font-bold">Renewal required within 30 days.</p>
                                </div>
                            </div>
                            <div className="flex flex-col gap-1.5 shrink-0">
                                <a
                                    href={getWhatsAppUrl(undefined, buildIspBatchAlertMessage(alerts.expiring, 'Vistaran ISP Expiring Soon (30 Days)'))}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 transition text-[9px] font-black uppercase tracking-wider flex items-center gap-1"
                                    title="Share Expiring ISPs on WhatsApp"
                                >
                                    <i className="fab fa-whatsapp"></i> Alert
                                </a>
                                <a
                                    href={getSmsUrl(undefined, buildIspBatchAlertMessage(alerts.expiring, 'Vistaran ISP Expiring Soon (30 Days)'))}
                                    className="px-3 py-1.5 rounded-xl bg-sky-600 text-white hover:bg-sky-700 transition text-[9px] font-black uppercase tracking-wider flex items-center gap-1"
                                    title="Send Expiring ISPs via SMS"
                                >
                                    <i className="fas fa-comment-sms"></i> SMS
                                </a>
                            </div>
                        </div>
                    )}
                    {alerts.lowStock.length > 0 && (
                        <div className="bg-indigo-50 dark:bg-indigo-900/20 border-2 border-indigo-500/30 p-5 rounded-[28px] flex items-center gap-4 shadow-lg shadow-indigo-500/5">
                            <div className="w-12 h-12 rounded-2xl bg-indigo-500 text-white flex items-center justify-center shrink-0">
                                <i className="fas fa-boxes-stacked text-xl"></i>
                            </div>
                            <div>
                                <p className="text-[9px] font-black text-indigo-500 uppercase tracking-widest">Inventory Alert</p>
                                <h4 className="text-sm font-black text-slate-800 dark:text-white leading-none mt-1">{alerts.lowStock.length} Low Stock Units</h4>
                                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 uppercase font-bold">Stock levels below minimum threshold.</p>
                            </div>
                        </div>
                    )}
                </div>
            )}

            <div className="bg-white dark:bg-slate-800 rounded-[32px] shadow-xl overflow-hidden border border-slate-100 dark:border-slate-700">
                <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-700">
                    <thead className="bg-slate-50 dark:bg-slate-900/50">
                        <tr>
                            <th className="px-6 py-4 text-left text-[10px] font-black text-slate-400 uppercase tracking-widest">ISP Entity</th>
                            <th className="px-6 py-4 text-left text-[10px] font-black text-slate-400 uppercase tracking-widest">Cycle Rate</th>
                            <th className="px-6 py-4 text-center text-[10px] font-black text-slate-400 uppercase tracking-widest">Status</th>
                            <th className="px-6 py-4 text-right text-[10px] font-black text-slate-400 uppercase tracking-widest">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                        {vendors.map(v => {
                            const status = getStatus(v.expiryDate);
                            return (
                                <tr key={v.id} className={`hover:bg-slate-50/50 group transition-colors ${status.type === 'critical' ? 'bg-rose-50/30' : ''}`}>
                                    <td className="px-6 py-4">
                                        <p className="font-black uppercase text-xs text-slate-800 dark:text-white flex items-center gap-2">
                                            {status.type === 'critical' && <i className="fas fa-triangle-exclamation text-rose-500 animate-pulse text-[10px]"></i>}
                                            {v.name}
                                        </p>
                                        <p className="text-[9px] text-slate-400 uppercase font-bold mt-1 tracking-tighter">CID/ACC: {v.customerID || 'UNASSIGNED'} • PLAN: {v.planName}</p>
                                        {(v.createdAt || v.lastUpdated) && (
                                            <div className="flex flex-wrap gap-2 mt-1.5">
                                                {v.createdAt && (
                                                    <span className="inline-flex items-center gap-1 text-[9px] font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-900 px-2 py-0.5 rounded-full">
                                                        <i className="fas fa-clock text-[8px] text-primary"></i>
                                                        Entry: {formatEntryDateTime(v.createdAt)}
                                                    </span>
                                                )}
                                                {v.lastUpdated && (
                                                    <span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full">
                                                        Updated: {formatEntryDateTime(v.lastUpdated)}
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </td>
                                    <td className="px-6 py-4">
                                        <p className="font-black text-sm text-slate-800 dark:text-white">₹{v.amount.toLocaleString()}</p>
                                        <p className="text-[8px] text-slate-400 uppercase font-black tracking-widest">/{v.billingCycle}</p>
                                    </td>
                                    <td className="px-6 py-4 text-center">
                                        <span className={`px-3 py-1 rounded-full text-[9px] font-black tracking-widest border ${status.color.replace('text-', 'border-').replace('bg-', 'bg-opacity-10 ')} ${status.color}`}>
                                            {status.label}
                                        </span>
                                        <p className="text-[8px] font-bold text-slate-400 mt-1 uppercase">EXP: {v.expiryDate}</p>
                                    </td>
                                    <td className="px-6 py-4 text-right flex justify-end gap-1 opacity-75 group-hover:opacity-100 transition-opacity">
                                        <button
                                            onClick={() => setViewingVendor(v)}
                                            className="p-2 text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-xl transition"
                                            title="View / Print Challan & PDF"
                                        >
                                            <i className="fas fa-print"></i>
                                        </button>
                                        <button
                                            onClick={() => exportExcel([v], `ISP_Challan_${v.id}`)}
                                            className="p-2 text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-xl transition"
                                            title="Download ISP Excel"
                                        >
                                            <i className="fas fa-file-excel"></i>
                                        </button>
                                        <a
                                            href={getWhatsAppUrl(undefined, buildIspAlertMessage(v, status.label))}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="p-2 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-xl transition"
                                            title="Send ISP Alert on WhatsApp"
                                        >
                                            <i className="fab fa-whatsapp"></i>
                                        </a>
                                        <a
                                            href={getSmsUrl(undefined, buildIspAlertMessage(v, status.label))}
                                            className="p-2 text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-900/20 rounded-xl transition"
                                            title="Send ISP Alert via SMS"
                                        >
                                            <i className="fas fa-comment-sms"></i>
                                        </a>
                                        {isAdmin && (
                                            <>
                                                <button onClick={() => { setEditingVendor(v); setIsModalOpen(true); }} className="p-2 text-primary hover:bg-primary/10 rounded-xl transition" title="Modify"><i className="fas fa-edit"></i></button>
                                                <button onClick={() => handleDelete(v.id)} className="p-2 text-red-500 hover:bg-red-50 rounded-xl transition" title="Delete"><i className="fas fa-trash-alt"></i></button>
                                            </>
                                        )}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
                {vendors.length === 0 && (
                    <div className="py-20 text-center opacity-20">
                        <i className="fas fa-network-wired text-6xl mb-4"></i>
                        <p className="text-xl font-black uppercase tracking-widest">No Active Connections</p>
                    </div>
                )}
            </div>

            {isModalOpen && (
                <div className="fixed inset-0 bg-slate-900/90 backdrop-blur-sm flex justify-center items-center z-[200] p-4 overflow-y-auto">
                    <div className="bg-white dark:bg-slate-900 rounded-[48px] shadow-2xl w-full max-w-2xl overflow-hidden border border-white/10 my-auto">
                        <header className="p-8 border-b dark:border-slate-800 flex justify-between items-center bg-white dark:bg-slate-900">
                            <div>
                                <h3 className="text-2xl font-black uppercase tracking-tighter text-slate-800 dark:text-white">{editingVendor ? 'Edit ISP Connection' : 'Register New ISP'}</h3>
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-1">Network Procurement Hub</p>
                            </div>
                            <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-red-500 text-3xl transition-all">&times;</button>
                        </header>
                        <form onSubmit={handleSave} className="p-8 space-y-8">
                            <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 px-4 py-3 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                                <span className="flex items-center gap-2">
                                    <i className="fas fa-clock"></i>
                                    Entry Date & Time: {formatEntryDateTime(editingVendor?.createdAt || new Date().toISOString())}
                                </span>
                                {editingVendor && (
                                    <span className="text-indigo-600 dark:text-indigo-300">
                                        Update Stamp: {formatEntryDateTime(new Date().toISOString())}
                                    </span>
                                )}
                            </div>
                            <div className="space-y-6">
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-2 tracking-widest ml-1">ISP Corporate Name</label>
                                    <div className="relative">
                                        <i className="fas fa-building absolute left-4 top-1/2 -translate-y-1/2 text-slate-300"></i>
                                        <input name="name" defaultValue={editingVendor?.name} required placeholder="Legal Provider Entity" className="w-full pl-12 pr-4 py-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-800 font-bold outline-none text-sm focus:ring-4 focus:ring-primary/10 focus:border-primary transition-all shadow-inner" />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-2 tracking-widest ml-1">Plan Designation</label>
                                        <input name="plan" defaultValue={editingVendor?.planName} required placeholder="e.g. 300Mbps Static IP" className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-800 font-bold text-sm outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary transition-all" />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-2 tracking-widest ml-1">Billing Interval</label>
                                        <select name="billingCycle" defaultValue={editingVendor?.billingCycle || 'Monthly'} className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-800 font-bold text-sm outline-none">
                                            <option value="Monthly">Monthly</option>
                                            <option value="Quarterly">Quarterly</option>
                                            <option value="Half-Yearly">Half-Yearly</option>
                                            <option value="Yearly">Yearly</option>
                                        </select>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-2 tracking-widest ml-1">Cycle Rate (INR)</label>
                                        <div className="relative">
                                            <span className="absolute left-4 top-1/2 -translate-y-1/2 font-black text-slate-400">₹</span>
                                            <input type="number" name="amount" defaultValue={editingVendor?.amount} required placeholder="Cycle Cost" className="w-full pl-10 pr-4 py-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-800 font-black text-sm outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary transition-all" />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-2 tracking-widest ml-1">Customer ID / Account No</label>
                                        <input name="cid" defaultValue={editingVendor?.customerID} placeholder="Unique Identification" className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-800 font-bold outline-none text-sm" />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-2 tracking-widest ml-1">Effective From (Date)</label>
                                        <input type="date" name="start" defaultValue={editingVendor?.startDate} required className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-800 font-bold text-sm outline-none" />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-2 tracking-widest ml-1">Expiration (Date)</label>
                                        <input type="date" name="expiry" defaultValue={editingVendor?.expiryDate} required className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-800 font-bold text-sm outline-none" />
                                    </div>
                                </div>
                            </div>
                            
                            <button type="submit" className="w-full bg-primary text-white font-black py-6 rounded-3xl uppercase shadow-2xl hover:bg-primary-hover active:scale-95 transition-all text-xs tracking-[0.2em] shadow-primary/30 flex items-center justify-center gap-3">
                                <i className="fas fa-plug"></i> Commit Protocol
                            </button>
                        </form>
                    </div>
                </div>
            )}

            {/* CHALLAN-STYLE ISP PRINT / PDF MODAL */}
            {viewingVendor && (() => {
                const isAll = viewingVendor === 'ALL';
                const challanRows = isAll ? vendors : [viewingVendor];
                const challanId = isAll ? `NET-CHN-${new Date().getFullYear()}` : viewingVendor.id;
                const challanDateIso = isAll
                    ? new Date().toISOString()
                    : (viewingVendor.createdAt || viewingVendor.startDate || new Date().toISOString());
                const totalCycleCost = challanRows.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

                return (
                    <div className="fixed inset-0 bg-black/90 backdrop-blur-xl flex justify-center items-center z-[180] p-4 overflow-y-auto">
                        <div className="bg-white rounded-[50px] w-full max-w-4xl min-h-[500px] flex flex-col my-auto shadow-2xl overflow-hidden border-[10px] border-white">
                            <header className="p-6 border-b flex flex-wrap justify-between items-center gap-3 no-print bg-slate-50/50">
                                <div className="flex flex-wrap gap-3 items-center">
                                    <div className="flex bg-slate-200 p-1 rounded-xl">
                                        <button onClick={() => setSelectedTemplate('classic')} className={`px-4 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all ${selectedTemplate === 'classic' ? 'bg-white text-primary shadow-sm' : 'text-slate-500'}`}>Classic</button>
                                        <button onClick={() => setSelectedTemplate('executive')} className={`px-4 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all ${selectedTemplate === 'executive' ? 'bg-white text-primary shadow-sm' : 'text-slate-500'}`}>Executive</button>
                                    </div>
                                    <div className="h-6 w-px bg-slate-300"></div>
                                    <button onClick={() => exportExcel(challanRows, `ISP_Challan_${challanId}`)} className="bg-emerald-600 text-white px-5 py-3 rounded-2xl font-black text-[10px] uppercase tracking-[0.2em] shadow-xl hover:bg-emerald-700 transition-all flex items-center gap-2">
                                        <i className="fas fa-file-excel"></i> Excel
                                    </button>
                                    <button onClick={handleDownloadChallanPDF} disabled={isGeneratingPDF} className="bg-rose-600 text-white px-6 py-3 rounded-2xl font-black text-[10px] uppercase tracking-[0.2em] shadow-xl hover:bg-rose-700 transition-all flex items-center gap-2">
                                        <i className={isGeneratingPDF ? 'fas fa-spinner fa-spin' : 'fas fa-file-pdf'}></i> PDF
                                    </button>
                                    <button onClick={() => window.print()} className="bg-slate-900 text-white px-6 py-3 rounded-2xl font-black text-[10px] uppercase tracking-[0.2em] shadow-xl hover:bg-black transition-all flex items-center gap-2">
                                        <i className="fas fa-print"></i> Print
                                    </button>
                                </div>
                                <button onClick={() => setViewingVendor(null)} className="w-12 h-12 rounded-full flex items-center justify-center text-slate-400 hover:text-red-500 hover:bg-red-50 transition-all text-3xl">&times;</button>
                            </header>

                            <div ref={printableRef} className={`p-14 text-slate-900 bg-white printable-area ${selectedTemplate === 'executive' ? 'border-t-[15px] border-primary' : ''}`}>
                                {selectedTemplate === 'classic' ? (
                                    <>
                                        <div className="flex justify-between border-b-[5px] border-slate-900 pb-8 mb-8">
                                            <div>
                                                <Logo className="h-14 w-auto grayscale brightness-0 mb-4" />
                                                <h1 className="text-4xl font-black uppercase tracking-tighter">Network ISP Challan</h1>
                                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.4em] mt-1">{companyDetails.name}</p>
                                            </div>
                                            <div className="text-right">
                                                <div className="bg-slate-900 text-white px-8 py-6 rounded-[35px] shadow-2xl shadow-slate-900/20">
                                                    <p className="text-[9px] font-black uppercase text-slate-400 mb-0.5 tracking-[0.2em]">Challan / Ref ID</p>
                                                    <p className="text-3xl font-black font-mono leading-none">{challanId}</p>
                                                </div>
                                                <p className="mt-4 text-xs font-black uppercase tracking-widest text-slate-900 underline underline-offset-4 decoration-2">
                                                    Date: {formatLongDateTime(challanDateIso)}
                                                </p>
                                                {!isAll && viewingVendor.lastUpdated && (
                                                    <p className="mt-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                                        Last Updated: {formatLongDateTime(viewingVendor.lastUpdated)}
                                                    </p>
                                                )}
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-8 mb-8">
                                            <div className="p-6 border-l-[6px] border-slate-900 bg-slate-50 rounded-r-[30px] flex flex-col justify-center">
                                                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Service Provider (ISP)</p>
                                                <p className="font-black text-lg uppercase leading-tight text-slate-900">
                                                    {isAll ? `All Network Providers (${challanRows.length} Links)` : viewingVendor.name}
                                                </p>
                                                {!isAll && (
                                                    <p className="text-[10px] font-bold text-slate-500 mt-1 uppercase">
                                                        Customer ID / Account: {viewingVendor.customerID || 'N/A'}
                                                    </p>
                                                )}
                                            </div>
                                            <div className="p-6 border-l-[6px] border-primary bg-primary/5 rounded-r-[30px] text-right flex flex-col justify-center">
                                                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Challan Purpose</p>
                                                <p className="font-black text-lg uppercase text-primary leading-none">
                                                    {isAll ? 'Network Procurement Registry' : `${viewingVendor.billingCycle} ISP Service Slip`}
                                                </p>
                                                <p className="text-xs font-black text-slate-700 mt-2">
                                                    Total Cycle Rate: ₹{totalCycleCost.toLocaleString('en-IN')}
                                                </p>
                                            </div>
                                        </div>
                                    </>
                                ) : (
                                    <div className="space-y-10">
                                        <div className="flex justify-between items-start">
                                            <div className="space-y-4">
                                                <Logo className="h-14 w-auto grayscale brightness-0" />
                                                <div>
                                                    <h1 className="text-4xl font-black uppercase tracking-tighter text-primary">Network ISP Challan</h1>
                                                    <div className="flex flex-wrap gap-3 mt-2">
                                                        <span className="bg-slate-900 text-white px-3 py-1 text-[10px] font-black uppercase tracking-widest rounded-md">REF: {challanId}</span>
                                                        <span className="bg-slate-100 text-slate-600 px-3 py-1 text-[10px] font-black uppercase tracking-widest rounded-md">Date: {formatEntryDateTime(challanDateIso)}</span>
                                                        {!isAll && viewingVendor.lastUpdated && (
                                                            <span className="bg-emerald-50 text-emerald-700 px-3 py-1 text-[10px] font-black uppercase tracking-widest rounded-md">Updated: {formatEntryDateTime(viewingVendor.lastUpdated)}</span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="text-right space-y-1">
                                                <p className="text-[10px] font-black uppercase tracking-[0.25em] text-slate-400">Authorized Logistics Entity</p>
                                                <p className="font-black text-lg uppercase text-slate-800">{companyDetails.name}</p>
                                                <p className="text-[10px] text-slate-500 font-bold uppercase leading-relaxed max-w-[240px] ml-auto">{companyDetails.address}</p>
                                            </div>
                                        </div>

                                        <div className="p-6 bg-slate-50 rounded-[32px] border-2 border-slate-100 grid grid-cols-3 gap-6">
                                            <div>
                                                <p className="text-[9px] font-black uppercase text-primary tracking-widest">Service Provider</p>
                                                <p className="text-sm font-black uppercase text-slate-800 mt-1">{isAll ? `${challanRows.length} ISP Connections` : viewingVendor.name}</p>
                                            </div>
                                            <div className="border-x border-slate-200 px-6 text-center">
                                                <p className="text-[9px] font-black uppercase text-slate-400 tracking-widest">Challan Category</p>
                                                <p className="text-sm font-black uppercase text-slate-800 mt-1">ISP Bandwidth / Lease Line</p>
                                            </div>
                                            <div className="text-right">
                                                <p className="text-[9px] font-black uppercase text-slate-400 tracking-widest">Total Cycle Value</p>
                                                <p className="text-lg font-black text-primary mt-1">₹{totalCycleCost.toLocaleString('en-IN')}</p>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                <table className="w-full mb-10 border-collapse mt-8">
                                    <thead className={`text-[10px] font-black uppercase tracking-widest ${selectedTemplate === 'executive' ? 'bg-primary text-white' : 'border-b-2 border-slate-900 text-slate-900'}`}>
                                        <tr>
                                            <th className="p-3.5 text-left w-10 rounded-l-xl">#</th>
                                            <th className="p-3.5 text-left">ISP & Plan Description</th>
                                            <th className="p-3.5 text-left">Customer ID</th>
                                            <th className="p-3.5 text-left">Entry Date & Time</th>
                                            <th className="p-3.5 text-center">Validity</th>
                                            <th className="p-3.5 text-right rounded-r-xl">Rate (₹)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {challanRows.map((item, idx) => {
                                            const itemStatus = getStatus(item.expiryDate);
                                            return (
                                                <tr key={item.id} className="border-b border-slate-100">
                                                    <td className="p-3.5 text-xs font-bold text-slate-400">{idx + 1}</td>
                                                    <td className="p-3.5">
                                                        <p className="font-black uppercase text-xs text-slate-800">{item.name}</p>
                                                        <p className="text-[10px] font-bold text-primary mt-0.5 uppercase">
                                                            {item.planName} • {item.billingCycle} • <span className="text-slate-500">{itemStatus.label}</span>
                                                        </p>
                                                    </td>
                                                    <td className="p-3.5 font-mono text-[11px] font-bold text-slate-600">{item.customerID || 'N/A'}</td>
                                                    <td className="p-3.5 text-[10px] font-bold text-slate-600 whitespace-nowrap">
                                                        {item.createdAt ? formatEntryDateTime(item.createdAt) : item.startDate}
                                                    </td>
                                                    <td className="p-3.5 text-center text-[10px] font-bold text-slate-600 whitespace-nowrap">
                                                        {item.startDate} to {item.expiryDate}
                                                    </td>
                                                    <td className="p-3.5 text-right font-black text-xs text-slate-900 whitespace-nowrap">
                                                        ₹{item.amount.toLocaleString('en-IN')}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>

                                <div className={`p-6 rounded-[28px] mb-10 ${selectedTemplate === 'executive' ? 'bg-primary/5 border-2 border-primary/10' : 'bg-slate-50 border'}`}>
                                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Challan Verification Notes</p>
                                    <p className="text-xs font-bold text-slate-700 leading-relaxed italic">
                                        Network ISP service subscription & renewal acknowledgement challan generated from Vistaran Network Procurement Hub. Total active cycle value: ₹{totalCycleCost.toLocaleString('en-IN')}.
                                    </p>
                                </div>

                                <div className="mt-20 grid grid-cols-2 gap-20 text-center">
                                    <div className="space-y-4">
                                        <div className="flex flex-col items-center gap-1">
                                            <p className="text-xs font-bold text-slate-800 uppercase">{realUser?.name || user?.name || 'IT Admin'}</p>
                                            <div className="w-full h-16 border-b-2 border-slate-200"></div>
                                        </div>
                                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Prepared / Verified By</p>
                                    </div>
                                    <div className="space-y-4">
                                        <div className="h-16 border-b-2 border-slate-200"></div>
                                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Vistaran Seal / Authorized Signatory</p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
};

export default InternetVendorManagement;
