
import React, { useState, useMemo, useRef } from 'react';
import { Invoice, Vendor, InventoryItem, InvoiceItem, Role } from '../types';
import { useAuth } from '../hooks/useAuth';
import { logUserAction } from '../utils/auditLogger';
import Logo from './icons/Logo';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

import { useSettings } from '../hooks/useSettings';
import { buildInvoiceMessage, getSmsUrl, getWhatsAppUrl } from '../utils/messaging';

const TRANSACTION_PURPOSES = [
    "Repair ke liye", 
    "Job Work", 
    "Returnable", 
    "Non-Returnable", 
    "Sample / Demo", 
    "Transfer",
    "Sales",
    "Logistics Sale"
];

interface InvoiceManagementProps {
    invoices: Invoice[];
    setInvoices: React.Dispatch<React.SetStateAction<Invoice[]>>;
    vendors: Vendor[];
    inventory: InventoryItem[];
    setInventory: React.Dispatch<React.SetStateAction<InventoryItem[]>>;
    globalFilter: string;
}

const InvoiceManagement: React.FC<InvoiceManagementProps> = ({ invoices, setInvoices, vendors, inventory, globalFilter }) => {
    const { user, realUser } = useAuth();
    const { companyDetails } = useSettings();
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [viewingInvoice, setViewingInvoice] = useState<Invoice | null>(null);
    const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
    const [invoiceToDelete, setInvoiceToDelete] = useState<Invoice | null>(null);
    const [isGeneratingPDF, setIsGeneratingPDF] = useState(false);
    const [selectedTemplate, setSelectedTemplate] = useState<'classic' | 'executive' | 'logistics'>('classic');
    const printableRef = useRef<HTMLDivElement>(null);

    const [selectedVendorId, setSelectedVendorId] = useState('');
    const [selectedPurpose, setSelectedPurpose] = useState(TRANSACTION_PURPOSES[3]); 
    const [isCustomPurpose, setIsCustomPurpose] = useState(false);
    const [customPurposeName, setCustomPurposeName] = useState('');
    const [paymentMode, setPaymentMode] = useState<'Cash' | 'UPI' | 'Bank Transfer'>('UPI');
    const [items, setItems] = useState<InvoiceItem[]>([]);
    const [dueDate, setDueDate] = useState('');
    const [deptName, setDeptName] = useState('');
    const [ticketId, setTicketId] = useState('');
    const [engineerName, setEngineerName] = useState('');
    const [notes, setNotes] = useState('');

    const [newItemDesc, setNewItemDesc] = useState('');
    const [newItemHsn, setNewItemHsn] = useState('');
    const [newItemQty, setNewItemQty] = useState<number>(1);
    const [newItemUnit] = useState('Nos');
    const [newItemRate, setNewItemRate] = useState<number>(0);
    const [newItemGst, setNewItemGst] = useState<number>(18);
    const [newItemRemarks, setNewItemRemarks] = useState('');

    const isAdmin = realUser?.role === Role.ADMIN || user?.role === Role.ADMIN;

    const filteredInvoices = useMemo(() => {
        const lower = globalFilter.toLowerCase();
        return invoices.filter(inv => {
            const vendor = vendors.find(v => v.id === inv.vendorId);
            return inv.id.toLowerCase().includes(lower) || (vendor?.name || '').toLowerCase().includes(lower);
        });
    }, [invoices, vendors, globalFilter]);

    const calculateTotals = (inv: Invoice) => {
        let subTotal = 0, taxTotal = 0;
        let cgst = 0, sgst = 0;
        inv.items.forEach(i => {
            const taxable = (i.rate * i.quantity) * (1 - (i.discount || 0) / 100);
            subTotal += taxable;
            const itemTax = taxable * (i.gstRate / 100);
            taxTotal += itemTax;
            cgst += itemTax / 2;
            sgst += itemTax / 2;
        });
        return { subTotal, taxTotal, cgst, sgst, grandTotal: Math.round(subTotal + taxTotal) };
    };

    const handleOpenEdit = (inv: Invoice) => {
        setEditingInvoice(inv);
        setSelectedVendorId(inv.vendorId);
        if (inv.purpose && TRANSACTION_PURPOSES.includes(inv.purpose)) {
            setSelectedPurpose(inv.purpose);
            setIsCustomPurpose(false);
            setCustomPurposeName('');
        } else if (inv.purpose) {
            setSelectedPurpose('OTHER');
            setIsCustomPurpose(true);
            setCustomPurposeName(inv.purpose);
        } else {
            setSelectedPurpose(TRANSACTION_PURPOSES[3]);
            setIsCustomPurpose(false);
            setCustomPurposeName('');
        }
        setItems([...inv.items]);
        setDueDate(inv.dueDate.split('T')[0]);
        setPaymentMode(inv.paymentMode);
        setDeptName(inv.departmentName || '');
        setTicketId(inv.ticketId || '');
        setEngineerName(inv.engineerName || '');
        setNotes(inv.notes || '');
        setIsCreateModalOpen(true);
    };

    const handleOpenCreate = () => {
        setEditingInvoice(null);
        setSelectedVendorId('');
        setSelectedPurpose(TRANSACTION_PURPOSES[3]);
        setIsCustomPurpose(false);
        setCustomPurposeName('');
        setItems([]);
        setDueDate(new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0]);
        setPaymentMode('UPI');
        setDeptName('');
        setTicketId('');
        setEngineerName('');
        setNotes('');
        setIsCreateModalOpen(true);
    };

    const exportCSV = () => {
        const headers = ["Invoice No", "Buyer", "Date", "Total Amount", "Purpose", "Dept"];
        const rows = filteredInvoices.map(inv => {
            const { grandTotal } = calculateTotals(inv);
            return [
                inv.id,
                vendors.find(v => v.id === inv.vendorId)?.name || 'Unknown',
                new Date(inv.dateIssued).toLocaleDateString(),
                grandTotal.toString(),
                inv.purpose || 'N/A',
                inv.departmentName || 'N/A'
            ];
        });
        const csvContent = [headers.join(","), ...rows.map(r => r.map(c => `"${c}"`).join(","))].join("\n");
        const blob = new Blob(["\ufeff" + csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `Vistaran_Material_Issue_Ledger.csv`;
        link.click();
    };

    const confirmDeleteInvoice = () => {
        if (!invoiceToDelete) return;
        setInvoices(prev => prev.filter(i => i.id !== invoiceToDelete.id));
        logUserAction(realUser || user, `Deleted Outward Invoice: ${invoiceToDelete.id}`);
        setInvoiceToDelete(null);
    };

    const handleAddItem = () => {
        if (!newItemDesc.trim()) return;
        setItems(prev => [...prev, { 
            id: `ITEM-${Date.now()}`, 
            description: newItemDesc, 
            hsn: newItemHsn, 
            quantity: isNaN(newItemQty) ? 0 : newItemQty, 
            unit: newItemUnit, 
            rate: isNaN(newItemRate) ? 0 : newItemRate, 
            gstRate: isNaN(newItemGst) ? 0 : newItemGst,
            remarks: newItemRemarks
        }]);
        setNewItemDesc(''); 
        setNewItemHsn(''); 
        setNewItemQty(1);
        setNewItemRate(0);
        setNewItemGst(18);
        setNewItemRemarks('');
    };

    const handleSaveInvoice = () => {
        if (!isAdmin || !selectedVendorId || items.length === 0 || !user) return;
        
        const invoiceData = { 
            vendorId: selectedVendorId, 
            items, 
            dueDate, 
            paymentMode, 
            departmentName: deptName, 
            ticketId, 
            engineerName,
            purpose: isCustomPurpose ? customPurposeName : selectedPurpose,
            notes
        };

        if (editingInvoice) {
            const updated: Invoice = { ...editingInvoice, ...invoiceData };
            setInvoices(prev => prev.map(i => i.id === editingInvoice.id ? updated : i));
            logUserAction(realUser || user, `Updated Material Issue ${editingInvoice.id}`);
        } else {
            const id = `TXI-${new Date().getFullYear()}-${(invoices.length + 1).toString().padStart(4, '0')}`;
            const newInvoice: Invoice = { 
                id, 
                dateIssued: new Date().toISOString(), 
                issuedByUserId: user.id, 
                ...invoiceData 
            };
            setInvoices(prev => [newInvoice, ...prev]);
            logUserAction(realUser || user, `Created Material Issue ${id}`);
        }
        setIsCreateModalOpen(false);
    };

    const handleDownloadPDF = async () => {
        if (!printableRef.current || !viewingInvoice) return;
        setIsGeneratingPDF(true);
        try {
            const element = printableRef.current;
            const canvas = await html2canvas(element, { 
                scale: 2, 
                useCORS: true, 
                backgroundColor: '#ffffff',
                logging: false
            });
            const imgData = canvas.toDataURL('image/jpeg', 0.95);
            const pdf = new jsPDF('p', 'mm', 'a4');
            const pageWidth = pdf.internal.pageSize.getWidth();
            const pageHeight = pdf.internal.pageSize.getHeight();
            const imgWidth = pageWidth;
            const imgHeight = (canvas.height * imgWidth) / canvas.width;
            
            let heightLeft = imgHeight;
            let position = 0;

            // First page
            pdf.addImage(imgData, 'JPEG', 0, position, imgWidth, imgHeight);
            heightLeft -= pageHeight;

            // Subsequent pages
            while (heightLeft > 0) {
                position = heightLeft - imgHeight;
                pdf.addPage();
                pdf.addImage(imgData, 'JPEG', 0, position, imgWidth, imgHeight);
                heightLeft -= pageHeight;
            }
            
            pdf.save(`Invoice-${viewingInvoice.id}.pdf`);
        } catch (error) {
            console.error("PDF Generation Error:", error);
            alert("Failed to generate PDF. Please try printing (Ctrl+P) and saving as PDF instead.");
        } finally { 
            setIsGeneratingPDF(false); 
        }
    };

    return (
        <div className="space-y-6">
            <header className="flex justify-between items-center no-print">
                <h2 className="text-3xl font-black text-slate-800 dark:text-slate-100 uppercase tracking-tighter">Invoicing Hub</h2>
                <div className="flex gap-2">
                    {isAdmin && (
                        <button onClick={exportCSV} className="bg-emerald-600 text-white font-black px-6 py-3 rounded-2xl shadow-xl hover:bg-emerald-700 transition-all text-xs uppercase tracking-widest flex items-center gap-2">
                            <i className="fas fa-file-csv"></i> CSV Export
                        </button>
                    )}
                    <button onClick={handleOpenCreate} className="bg-primary text-white font-black px-6 py-3 rounded-2xl shadow-xl hover:bg-primary-hover active:scale-95 text-xs uppercase tracking-widest flex items-center gap-2"><i className="fas fa-plus"></i> Create Invoice</button>
                </div>
            </header>

            <div className="bg-white dark:bg-slate-800 rounded-[32px] shadow-xl overflow-hidden border border-slate-100 dark:border-slate-700 no-print">
                <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-700">
                        <thead className="bg-slate-50 dark:bg-slate-900/50">
                            <tr>
                                <th className="px-6 py-4 text-left text-[10px] font-black uppercase tracking-widest text-slate-400">Invoice #</th>
                                <th className="px-6 py-4 text-left text-[10px] font-black uppercase tracking-widest text-slate-400">Buyer Entity</th>
                                <th className="px-6 py-4 text-center text-[10px] font-black uppercase tracking-widest text-slate-400">Total Value</th>
                                <th className="px-6 py-4 text-right text-[10px] font-black uppercase tracking-widest text-slate-400">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                            {filteredInvoices.map(inv => {
                                const { grandTotal } = calculateTotals(inv);
                                const vendor = vendors.find(v => v.id === inv.vendorId);
                                const invoiceMsg = buildInvoiceMessage(inv, vendor?.name || 'Customer', grandTotal, companyDetails.name);
                                const vendorWa = vendor?.whatsapp || vendor?.phone;
                                const vendorPhone = vendor?.phone || vendor?.whatsapp;
                                return (
                                    <tr key={inv.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/20 transition-colors group">
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <p className="font-mono font-black text-primary text-xs">{inv.id}</p>
                                            <p className="text-[10px] text-slate-400 mt-0.5">{new Date(inv.dateIssued).toLocaleDateString()}</p>
                                        </td>
                                        <td className="px-6 py-4 text-sm font-bold text-slate-700 dark:text-slate-200 uppercase">{vendor?.name}</td>
                                        <td className="px-6 py-4 text-center font-black text-slate-900 dark:text-white">₹{grandTotal.toLocaleString()}</td>
                                        <td className="px-6 py-4 text-right flex justify-end gap-1 opacity-75 group-hover:opacity-100 transition-opacity">
                                            <a
                                                href={getWhatsAppUrl(vendorWa, invoiceMsg)}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="p-2 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/30 rounded-xl transition"
                                                title="Share Invoice on WhatsApp"
                                            >
                                                <i className="fab fa-whatsapp"></i>
                                            </a>
                                            <a
                                                href={getSmsUrl(vendorPhone, invoiceMsg)}
                                                className="p-2 text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-900/30 rounded-xl transition"
                                                title="Send Invoice Summary via SMS"
                                            >
                                                <i className="fas fa-comment-sms"></i>
                                            </a>
                                            <button onClick={() => setViewingInvoice(inv)} className="p-2 text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 rounded-xl transition" title="View Invoice"><i className="fas fa-eye"></i></button>
                                            {isAdmin && (
                                                <>
                                                    <button onClick={() => handleOpenEdit(inv)} className="p-2 text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-xl transition" title="Edit"><i className="fas fa-edit"></i></button>
                                                    <button onClick={() => setInvoiceToDelete(inv)} className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-xl transition" title="Delete"><i className="fas fa-trash-alt"></i></button>
                                                </>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>

            {isCreateModalOpen && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-center z-[100] p-4 overflow-y-auto">
                    <div className="bg-white dark:bg-slate-800 rounded-[40px] shadow-2xl w-full max-w-6xl max-h-[95vh] flex flex-col overflow-hidden border border-white/10 my-auto">
                        <header className="p-8 border-b dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30 flex justify-between items-center shrink-0">
                            <div>
                                <h3 className="text-2xl font-black uppercase tracking-tighter text-slate-800 dark:text-white">{editingInvoice ? 'Edit Outward Invoice' : 'New Outward Invoice'}</h3>
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-1">Vistaran Commercial Protocol v2.0</p>
                            </div>
                            <button onClick={() => setIsCreateModalOpen(false)} className="text-slate-400 hover:text-red-500 text-3xl transition-all">&times;</button>
                        </header>
                        
                        <div className="p-8 overflow-y-auto space-y-8 flex-1 custom-scrollbar">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                <div>
                                    <label className="text-[10px] font-black uppercase text-slate-400 mb-2 block tracking-widest">Buyer / Consignee</label>
                                    <select value={selectedVendorId} onChange={e => setSelectedVendorId(e.target.value)} className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-900 font-bold text-sm outline-none">
                                        <option value="">-- Select Vendor --</option>
                                        {vendors.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className="text-[10px] font-black uppercase text-slate-400 mb-2 block tracking-widest">Department</label>
                                    <input value={deptName} onChange={e => setDeptName(e.target.value)} placeholder="Recipient Department" className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-900 font-bold text-sm outline-none" />
                                </div>
                                <div>
                                    <label className="text-[10px] font-black uppercase text-slate-400 mb-2 block tracking-widest">Transaction Purpose</label>
                                    <select value={isCustomPurpose ? 'OTHER' : selectedPurpose} onChange={e => {
                                        if (e.target.value === 'OTHER') {
                                            setIsCustomPurpose(true);
                                            setSelectedPurpose('OTHER');
                                        } else {
                                            setIsCustomPurpose(false);
                                            setSelectedPurpose(e.target.value);
                                        }
                                    }} className="w-full p-4 border-2 border-slate-100 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-900 font-bold text-sm outline-none">
                                        {TRANSACTION_PURPOSES.map(p => <option key={p} value={p}>{p}</option>)}
                                        <option value="OTHER">➕ Other / Custom...</option>
                                    </select>
                                    {isCustomPurpose && (
                                        <input 
                                            type="text" 
                                            value={customPurposeName} 
                                            onChange={e => setCustomPurposeName(e.target.value)} 
                                            placeholder="Enter Custom Purpose..."
                                            className="w-full p-4 mt-3 border-2 border-primary/20 dark:border-primary/50 rounded-2xl bg-primary/5 font-bold text-sm outline-none focus:ring-2 focus:ring-primary/20 transition-all" 
                                            required
                                        />
                                    )}
                                </div>
                            </div>

                            <div className="p-8 bg-primary/5 rounded-[35px] border-2 border-primary/20 space-y-6">
                                <div className="flex justify-between items-center mb-2 px-1">
                                    <h4 className="text-[10px] font-black uppercase text-primary tracking-widest">Itemized Distribution Ledger</h4>
                                    <button 
                                        type="button"
                                        onClick={() => {
                                            const mockItems = Array.from({ length: 25 }, (_, i) => ({
                                                id: `INV-ITEM-${Date.now()}-${i}`,
                                                description: `Test Component ${i + 1} - Industrial Grade`,
                                                quantity: Math.floor(Math.random() * 5) + 1,
                                                unit: 'Nos',
                                                rate: Math.floor(Math.random() * 5000) + 500,
                                                gstRate: 18,
                                                hsn: '8471'
                                            }));
                                            setItems(mockItems);
                                        }}
                                        className="text-[9px] font-black text-primary uppercase hover:underline bg-white/50 px-3 py-1 rounded-full border border-primary/20"
                                    >
                                        ⚡ Fill 25 Items (Test)
                                    </button>
                                </div>
                                <div className="grid grid-cols-12 gap-3 items-end">
                                    <div className="col-span-12 lg:col-span-4">
                                        <label className="text-[9px] font-black text-slate-400 uppercase mb-1 block ml-1">Description of Goods</label>
                                        <input list="inv-items" value={newItemDesc} onChange={e => setNewItemDesc(e.target.value)} placeholder="Material Name..." className="w-full p-4 border-2 border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 font-bold text-sm outline-none shadow-sm focus:border-primary transition-all" />
                                        <datalist id="inv-items">{inventory.map(i => <option key={i.id} value={i.name} />)}</datalist>
                                    </div>
                                    <div className="col-span-4 lg:col-span-2">
                                        <label className="text-[9px] font-black text-slate-400 uppercase mb-1 block ml-1">HSN/SAC</label>
                                        <input value={newItemHsn} onChange={e => setNewItemHsn(e.target.value)} placeholder="8517..." className="w-full p-4 border-2 border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 font-black text-sm outline-none shadow-sm focus:border-primary transition-all" />
                                    </div>
                                    <div className="col-span-4 lg:col-span-1">
                                        <label className="text-[9px] font-black text-slate-400 uppercase mb-1 block ml-1">Qty</label>
                                        <input type="number" value={isNaN(newItemQty) ? '' : newItemQty} onChange={e => setNewItemQty(e.target.value === '' ? NaN : parseFloat(e.target.value))} className="w-full p-4 border-2 border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 font-black text-sm outline-none shadow-sm focus:border-primary transition-all" />
                                    </div>
                                    <div className="col-span-4 lg:col-span-2">
                                        <label className="text-[9px] font-black text-slate-400 uppercase mb-1 block ml-1">Rate</label>
                                        <input type="number" value={isNaN(newItemRate) ? '' : newItemRate} onChange={e => setNewItemRate(e.target.value === '' ? NaN : parseFloat(e.target.value))} className="w-full p-4 border-2 border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 font-black text-sm outline-none shadow-sm focus:border-primary transition-all" />
                                    </div>
                                    <div className="col-span-12 lg:col-span-3">
                                        <div className="flex gap-2">
                                            <div className="flex-1">
                                                <label className="text-[9px] font-black text-slate-400 uppercase mb-1 block ml-1">GST %</label>
                                                <input type="number" value={isNaN(newItemGst) ? '' : newItemGst} onChange={e => setNewItemGst(e.target.value === '' ? NaN : parseFloat(e.target.value))} className="w-full p-4 border-2 border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 font-black text-sm outline-none shadow-sm focus:border-primary transition-all" placeholder="18" />
                                            </div>
                                            <button onClick={handleAddItem} className="bg-primary text-white p-4 rounded-xl shadow-xl hover:bg-primary-hover active:scale-95 transition-all mt-4"><i className="fas fa-plus"></i></button>
                                        </div>
                                    </div>
                                </div>

                                <div className="space-y-2 mt-4">
                                    {items.map(i => (
                                        <div key={i.id} className="flex flex-col md:flex-row justify-between items-start md:items-center p-5 bg-white dark:bg-slate-800 rounded-2xl border-2 border-slate-100 dark:border-slate-700 shadow-sm transition-all">
                                            <div className="flex-1 min-w-0">
                                                <p className="font-black text-sm uppercase text-slate-800 dark:text-slate-100 truncate">{i.description}</p>
                                                <p className="text-[9px] font-bold text-slate-400 uppercase mt-1">HSN: {i.hsn || 'N/A'} • GST: {i.gstRate}% • Rate: ₹{i.rate.toLocaleString()}</p>
                                            </div>
                                            <div className="flex items-center gap-6 mt-3 md:mt-0 shrink-0">
                                                <div className="px-4 py-1.5 bg-slate-50 dark:bg-slate-900 rounded-lg border dark:border-slate-700 text-center">
                                                    <span className="text-xs font-black text-slate-700 dark:text-slate-300">₹{(i.rate * i.quantity).toLocaleString()}</span>
                                                    <span className="text-[9px] font-black text-slate-400 uppercase ml-1.5">({i.quantity} {i.unit})</span>
                                                </div>
                                                <button onClick={() => setItems(items.filter(it => it.id !== i.id))} className="w-8 h-8 rounded-full flex items-center justify-center text-red-400 hover:text-red-600 hover:bg-red-50 transition-colors"><i className="fas fa-times"></i></button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                            
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                                <div className="space-y-4">
                                    <label className="text-[10px] font-black uppercase text-slate-400 block tracking-widest">Internal Logistics Refs</label>
                                    <div className="grid grid-cols-2 gap-4">
                                        <input value={ticketId} onChange={e => setTicketId(e.target.value)} placeholder="Ticket Ref #" className="p-4 border-2 rounded-2xl bg-slate-50 dark:bg-slate-900 font-bold text-sm outline-none" />
                                        <input value={engineerName} onChange={e => setEngineerName(e.target.value)} placeholder="Engineer Name" className="p-4 border-2 rounded-2xl bg-slate-50 dark:bg-slate-900 font-bold text-sm outline-none" />
                                    </div>
                                </div>
                                <div className="space-y-4">
                                    <label className="text-[10px] font-black uppercase text-slate-400 block tracking-widest">Master Note / Remark</label>
                                    <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="General consignment notes..." className="w-full p-4 border-2 rounded-2xl bg-slate-50 dark:bg-slate-900 font-bold text-sm outline-none h-24 resize-none shadow-inner"></textarea>
                                </div>
                            </div>
                        </div>

                        <footer className="p-8 border-t dark:border-slate-700 flex justify-end gap-4 bg-white dark:bg-slate-900">
                            <button onClick={() => setIsCreateModalOpen(false)} className="px-10 py-4 font-black text-slate-400 hover:text-slate-600 transition-all uppercase tracking-widest text-[10px]">Discard</button>
                            <button onClick={handleSaveInvoice} disabled={items.length === 0 || !selectedVendorId} className="bg-primary text-white font-black px-16 py-4 rounded-2xl shadow-2xl hover:bg-primary-hover active:scale-95 transition-all uppercase tracking-[0.2em] text-xs disabled:opacity-30">Commit Material Outward</button>
                        </footer>
                    </div>
                </div>
            )}

            {viewingInvoice && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-xl flex justify-center items-center z-[150] p-4 overflow-y-auto">
                    <div className="bg-white rounded-[50px] w-full max-w-4xl min-h-[500px] flex flex-col my-auto shadow-2xl overflow-hidden border-[10px] border-white">
                         <header className="p-6 border-b flex justify-between items-center no-print bg-slate-50/50">
                            <div className="flex gap-4 items-center">
                                <div className="flex bg-slate-200 dark:bg-slate-700 p-1 rounded-xl">
                                    <button onClick={() => setSelectedTemplate('classic')} className={`px-4 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all ${selectedTemplate === 'classic' ? 'bg-white text-primary shadow-sm' : 'text-slate-500'}`}>Classic</button>
                                    <button onClick={() => setSelectedTemplate('executive')} className={`px-4 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all ${selectedTemplate === 'executive' ? 'bg-white text-primary shadow-sm' : 'text-slate-500'}`}>Executive</button>
                                    <button onClick={() => setSelectedTemplate('logistics')} className={`px-4 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all ${selectedTemplate === 'logistics' ? 'bg-white text-primary shadow-sm' : 'text-slate-500'}`}>Logistics</button>
                                </div>
                                <div className="h-6 w-px bg-slate-300"></div>
                                <button onClick={handleDownloadPDF} disabled={isGeneratingPDF} className="bg-rose-600 text-white px-8 py-3 rounded-2xl font-black text-[10px] uppercase tracking-[0.2em] shadow-xl hover:bg-rose-700 transition-all flex items-center gap-2"><i className={isGeneratingPDF ? "fas fa-spinner fa-spin" : "fas fa-file-pdf"}></i> PDF</button>
                                <button onClick={() => window.print()} className="bg-slate-900 text-white px-8 py-3 rounded-2xl font-black text-[10px] uppercase tracking-[0.2em] shadow-xl hover:bg-black transition-all flex items-center gap-2"><i className="fas fa-print"></i> Print</button>
                                {(() => {
                                    const viewVendor = vendors.find(v => v.id === viewingInvoice.vendorId);
                                    const viewTotals = calculateTotals(viewingInvoice);
                                    const msg = buildInvoiceMessage(viewingInvoice, viewVendor?.name || 'Customer', viewTotals.grandTotal, companyDetails.name);
                                    return (
                                        <>
                                            <a
                                                href={getWhatsAppUrl(viewVendor?.whatsapp || viewVendor?.phone, msg)}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="bg-emerald-600 text-white px-5 py-3 rounded-2xl font-black text-[10px] uppercase tracking-[0.2em] shadow-xl hover:bg-emerald-700 transition-all flex items-center gap-2"
                                            >
                                                <i className="fab fa-whatsapp"></i> WhatsApp
                                            </a>
                                            <a
                                                href={getSmsUrl(viewVendor?.phone || viewVendor?.whatsapp, msg)}
                                                className="bg-sky-600 text-white px-5 py-3 rounded-2xl font-black text-[10px] uppercase tracking-[0.2em] shadow-xl hover:bg-sky-700 transition-all flex items-center gap-2"
                                            >
                                                <i className="fas fa-comment-sms"></i> SMS
                                            </a>
                                        </>
                                    );
                                })()}
                            </div>
                            <button onClick={() => setViewingInvoice(null)} className="w-12 h-12 rounded-full flex items-center justify-center text-slate-400 hover:text-red-500 transition-all text-3xl">&times;</button>
                        </header>

                        <div ref={printableRef} className={`p-16 text-slate-900 bg-white printable-area ${selectedTemplate === 'executive' ? 'border-t-[15px] border-primary' : ''} ${selectedTemplate === 'logistics' ? 'font-serif' : ''}`}>
                            {selectedTemplate === 'classic' ? (
                                <>
                                    <div className="flex justify-between border-b-[5px] border-slate-900 pb-10 mb-10">
                                        <div>
                                            <Logo className="h-14 w-auto grayscale brightness-0 mb-4" />
                                            <h1 className="text-4xl font-black uppercase tracking-tighter">{viewingInvoice.purpose === 'Sales' ? 'Tax Invoice' : 'Material Issue'}</h1>
                                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.4em] mt-1">{companyDetails.name}</p>
                                        </div>
                                        <div className="text-right">
                                            <div className="bg-slate-900 text-white px-8 py-6 rounded-[35px] shadow-2xl">
                                                <p className="text-[9px] font-black uppercase text-slate-400 mb-0.5 tracking-[0.2em]">Voucher ID</p>
                                                <p className="text-3xl font-black font-mono leading-none">{viewingInvoice.id}</p>
                                            </div>
                                            <p className="mt-4 text-xs font-black uppercase tracking-widest text-slate-900 underline underline-offset-4 decoration-2">Date: {new Date(viewingInvoice.dateIssued).toLocaleDateString('en-IN', { dateStyle: 'long' })}</p>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-10 mb-10">
                                        <div className="p-6 border-l-[6px] border-slate-900 bg-slate-50 rounded-r-[30px]">
                                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Buyer / Consignee</p>
                                            <p className="font-black text-xl uppercase leading-tight text-slate-900">{vendors.find(v => v.id === viewingInvoice.vendorId)?.name}</p>
                                            {viewingInvoice.departmentName && <p className="text-xs font-bold text-slate-500 mt-1 uppercase">Dept: {viewingInvoice.departmentName}</p>}
                                            {vendors.find(v => v.id === viewingInvoice.vendorId)?.gstin && <p className="text-[9px] font-black text-slate-400 mt-2 uppercase">GSTIN: {vendors.find(v => v.id === viewingInvoice.vendorId)?.gstin}</p>}
                                        </div>
                                        <div className="p-6 border-l-[6px] border-primary bg-primary/5 rounded-r-[30px] text-right">
                                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Issue Logic</p>
                                            <p className="font-black text-xl uppercase text-primary leading-none">{viewingInvoice.purpose || 'Stock Out'}</p>
                                            {viewingInvoice.ticketId && <p className="text-xs font-bold text-slate-500 mt-1">Ticket Ref: #{viewingInvoice.ticketId}</p>}
                                        </div>
                                    </div>
                                </>
                            ) : selectedTemplate === 'executive' ? (
                                <div className="space-y-12">
                                    <div className="flex justify-between items-start">
                                        <div className="space-y-6">
                                            <Logo className="h-16 w-auto grayscale brightness-0" />
                                            <div>
                                                <h1 className="text-5xl font-black uppercase tracking-tighter text-primary">{viewingInvoice.purpose === 'Sales' ? 'Tax Invoice' : 'Outward Ledger'}</h1>
                                                <div className="flex gap-4 mt-2">
                                                    <span className="bg-slate-900 text-white px-3 py-1 text-[10px] font-black uppercase tracking-widest rounded-md">REF: {viewingInvoice.id}</span>
                                                    <span className="bg-slate-100 text-slate-500 px-3 py-1 text-[10px] font-black uppercase tracking-widest rounded-md">DATE: {new Date(viewingInvoice.dateIssued).toLocaleDateString()}</span>
                                                </div>
                                            </div>
                                        </div>
                                        <div className="text-right space-y-2">
                                            <p className="text-[11px] font-black uppercase tracking-[0.3em] text-slate-400">Authorized Transfer Document</p>
                                            <p className="font-black text-lg uppercase text-slate-800">{companyDetails.name}</p>
                                            <p className="text-[10px] text-slate-500 font-bold uppercase leading-relaxed max-w-[250px] ml-auto">{companyDetails.address}</p>
                                            <p className="text-[10px] font-black text-primary uppercase">GSTIN: {companyDetails.gstin}</p>
                                        </div>
                                    </div>

                                    <div className="p-8 bg-slate-50 rounded-[40px] border-2 border-slate-100 grid grid-cols-3 gap-8">
                                        <div className="space-y-1">
                                            <p className="text-[9px] font-black uppercase text-primary tracking-widest">Recipient</p>
                                            <p className="text-lg font-black uppercase text-slate-800">{vendors.find(v => v.id === viewingInvoice.vendorId)?.name}</p>
                                            <p className="text-[10px] font-bold text-slate-500 uppercase">{viewingInvoice.departmentName || 'General Fleet'}</p>
                                            {vendors.find(v => v.id === viewingInvoice.vendorId)?.gstin && <p className="text-[9px] font-black text-slate-400 mt-1 uppercase">GSTIN: {vendors.find(v => v.id === viewingInvoice.vendorId)?.gstin}</p>}
                                        </div>
                                        <div className="space-y-1 border-x border-slate-200 px-8 text-center">
                                            <p className="text-[9px] font-black uppercase text-slate-400 tracking-widest">Dispatch Reason</p>
                                            <p className="text-lg font-black uppercase text-slate-800">{viewingInvoice.purpose || 'Standard Out'}</p>
                                            {viewingInvoice.ticketId && <p className="text-[10px] font-black text-primary">Support: #{viewingInvoice.ticketId}</p>}
                                        </div>
                                        <div className="space-y-1 text-right">
                                            <p className="text-[9px] font-black uppercase text-slate-400 tracking-widest">Verification</p>
                                            <p className="text-lg font-black uppercase text-slate-800">{viewingInvoice.engineerName || 'Verified'}</p>
                                            <p className="text-[10px] font-bold text-slate-500 uppercase">Engineer ID</p>
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <div className="space-y-8">
                                    <div className="flex justify-between items-start border-b-2 border-slate-900 pb-6">
                                        <div className="space-y-2">
                                            <h1 className="text-4xl font-serif font-bold italic text-slate-900">Tax Invoice</h1>
                                            <p className="text-xs font-bold uppercase tracking-widest text-slate-500">Logistics & Supply Chain Division</p>
                                            <div className="mt-4">
                                                <p className="text-lg font-bold text-slate-900">{companyDetails.name}</p>
                                                <p className="text-[10px] text-slate-600 max-w-xs">{companyDetails.address}</p>
                                                <p className="text-[10px] font-bold text-slate-900 mt-1">GSTIN: {companyDetails.gstin} | State: {companyDetails.state} ({companyDetails.stateCode})</p>
                                            </div>
                                        </div>
                                        <div className="text-right space-y-4">
                                            <Logo className="h-12 w-auto grayscale brightness-0 ml-auto" />
                                            <div className="space-y-1">
                                                <p className="text-xs font-bold text-slate-500 uppercase">Invoice Number</p>
                                                <p className="text-2xl font-serif font-bold text-slate-900">{viewingInvoice.id}</p>
                                            </div>
                                            <div className="space-y-1">
                                                <p className="text-xs font-bold text-slate-500 uppercase">Date of Issue</p>
                                                <p className="text-sm font-bold text-slate-900">{new Date(viewingInvoice.dateIssued).toLocaleDateString('en-IN')}</p>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-0 border border-slate-900">
                                        <div className="p-6 border-r border-slate-900">
                                            <p className="text-[10px] font-bold text-slate-500 uppercase mb-2">Details of Receiver (Billed To)</p>
                                            <p className="text-lg font-bold text-slate-900">{vendors.find(v => v.id === viewingInvoice.vendorId)?.name}</p>
                                            <p className="text-[10px] text-slate-600 mt-1">{vendors.find(v => v.id === viewingInvoice.vendorId)?.address || 'Address Not Provided'}</p>
                                            <p className="text-[10px] font-bold text-slate-900 mt-2">GSTIN: {vendors.find(v => v.id === viewingInvoice.vendorId)?.gstin || 'URD'}</p>
                                            <p className="text-[10px] font-bold text-slate-900">State: {vendors.find(v => v.id === viewingInvoice.vendorId)?.state || 'N/A'}</p>
                                        </div>
                                        <div className="p-6">
                                            <p className="text-[10px] font-bold text-slate-500 uppercase mb-2">Details of Consignee (Shipped To)</p>
                                            <p className="text-lg font-bold text-slate-900">{vendors.find(v => v.id === viewingInvoice.vendorId)?.name}</p>
                                            <p className="text-[10px] text-slate-600 mt-1">{viewingInvoice.departmentName || 'Main Facility'}</p>
                                            <p className="text-[10px] font-bold text-slate-900 mt-2">Place of Supply: {vendors.find(v => v.id === viewingInvoice.vendorId)?.state || 'N/A'}</p>
                                            <p className="text-[10px] font-bold text-slate-900">Delivery Method: {viewingInvoice.deliveryMethod || 'Surface Logistics'}</p>
                                        </div>
                                    </div>
                                </div>
                            )}

                            <table className="w-full mb-0 border-collapse mt-10 border border-slate-900">
                                <thead className={`text-[10px] font-black uppercase tracking-widest ${selectedTemplate === 'executive' ? 'bg-primary text-white' : selectedTemplate === 'logistics' ? 'bg-slate-100 text-slate-900 border-b border-slate-900' : 'border-b-2 border-slate-900 text-slate-900'}`}>
                                    <tr>
                                        <th className="p-3 text-left w-12 border-r border-slate-900">#</th>
                                        <th className="p-3 text-left border-r border-slate-900">Description of Goods</th>
                                        <th className="p-3 text-center border-r border-slate-900">HSN</th>
                                        <th className="p-3 text-center border-r border-slate-900">Qty</th>
                                        <th className="p-3 text-right border-r border-slate-900">Rate</th>
                                        <th className="p-3 text-right">Total</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {viewingInvoice.items.map((i, idx) => (
                                        <tr key={i.id} className="border-b border-slate-900">
                                            <td className="p-3 text-xs font-bold text-slate-600 border-r border-slate-900">{idx + 1}</td>
                                            <td className="p-3 font-bold uppercase text-xs text-slate-800 border-r border-slate-900">
                                                {i.description}
                                                {i.gstRate > 0 && <span className="block text-[8px] text-slate-400 mt-0.5">GST @ {i.gstRate}% Included</span>}
                                            </td>
                                            <td className="p-3 text-center text-xs font-bold text-slate-600 border-r border-slate-900">{i.hsn || '---'}</td>
                                            <td className="p-3 text-center text-xs font-bold text-slate-600 border-r border-slate-900">{i.quantity}</td>
                                            <td className="p-3 text-right text-xs font-bold text-slate-600 border-r border-slate-900">₹{i.rate.toLocaleString()}</td>
                                            <td className="p-3 text-right font-bold text-xs text-slate-900">₹{(i.rate * i.quantity).toLocaleString()}</td>
                                        </tr>
                                    ))}
                                    {/* Empty rows to fill space in logistics template */}
                                    {selectedTemplate === 'logistics' && Array.from({ length: Math.max(0, 8 - viewingInvoice.items.length) }).map((_, i) => (
                                        <tr key={`empty-${i}`} className="border-b border-slate-900 h-8">
                                            <td className="border-r border-slate-900"></td>
                                            <td className="border-r border-slate-900"></td>
                                            <td className="border-r border-slate-900"></td>
                                            <td className="border-r border-slate-900"></td>
                                            <td className="border-r border-slate-900"></td>
                                            <td></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            
                            <div className="flex justify-end mb-0">
                                <div className={`p-6 border-x border-b border-slate-900 w-full max-w-md space-y-2 ${selectedTemplate === 'executive' ? 'bg-primary text-white' : 'bg-white text-slate-900'}`}>
                                    <div className="flex justify-between text-[10px] font-bold uppercase tracking-widest">
                                        <span>Taxable Value</span>
                                        <span>₹{calculateTotals(viewingInvoice).subTotal.toLocaleString()}</span>
                                    </div>
                                    {(viewingInvoice.purpose === 'Sales' || viewingInvoice.purpose === 'Logistics Sale' || selectedTemplate === 'logistics') ? (
                                        <>
                                            <div className="flex justify-between text-[10px] font-bold uppercase tracking-widest text-slate-500">
                                                <span>CGST (Central Tax)</span>
                                                <span>₹{calculateTotals(viewingInvoice).cgst.toLocaleString()}</span>
                                            </div>
                                            <div className="flex justify-between text-[10px] font-bold uppercase tracking-widest text-slate-500">
                                                <span>SGST (State Tax)</span>
                                                <span>₹{calculateTotals(viewingInvoice).sgst.toLocaleString()}</span>
                                            </div>
                                        </>
                                    ) : (
                                        <div className="flex justify-between text-[10px] font-bold uppercase tracking-widest text-slate-500">
                                            <span>Estimated Tax</span>
                                            <span>₹{calculateTotals(viewingInvoice).taxTotal.toLocaleString()}</span>
                                        </div>
                                    )}
                                    <div className="flex justify-between items-center pt-2 border-t border-slate-900">
                                        <span className="text-xs font-black uppercase tracking-[0.2em]">Total Invoice Value</span>
                                        <span className="text-xl font-black">₹{calculateTotals(viewingInvoice).grandTotal.toLocaleString()}</span>
                                    </div>
                                </div>
                            </div>

                            {selectedTemplate === 'logistics' && (
                                <div className="border-x border-b border-slate-900 p-4">
                                    <p className="text-[8px] font-bold uppercase text-slate-400 mb-1">Total Amount in Words</p>
                                    <p className="text-[10px] font-bold italic text-slate-800 uppercase">Rupees {calculateTotals(viewingInvoice).grandTotal.toLocaleString()} Only</p>
                                </div>
                            )}

                            <div className={`p-8 rounded-b-[35px] mb-12 border-x border-b border-slate-900 ${selectedTemplate === 'executive' ? 'bg-primary/5' : 'bg-slate-50'}`}>
                                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-2">Terms & Acknowledgement</p>
                                <p className="text-xs font-bold text-slate-700 leading-relaxed italic">{viewingInvoice.notes || 'The above listed goods have been issued for operational use as per policy. Any discrepancies must be reported within 24 hours of receipt.'}</p>
                            </div>

                            <div className="mt-20 grid grid-cols-2 gap-20 text-center">
                                <div className="space-y-4">
                                    <div className="h-20 border-b-2 border-slate-200"></div>
                                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Receiver's Signature & Stamp</p>
                                </div>
                                <div className="space-y-4">
                                    <div className="h-20 border-b-2 border-slate-200 flex items-end justify-center pb-2">
                                         <p className="text-[9px] font-black text-primary uppercase">Digitally Signed by Vistaran Hub</p>
                                    </div>
                                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">For {companyDetails.name}</p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* DELETE INVOICE CONFIRMATION */}
            {invoiceToDelete && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex justify-center items-center z-[300] p-4 modal-backdrop">
                    <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-2xl p-8 w-full max-w-md text-center modal-content border border-white/10">
                        <div className="text-red-500 mb-4"><i className="fas fa-exclamation-triangle fa-3x"></i></div>
                        <h2 className="text-2xl font-black text-slate-800 dark:text-slate-100 uppercase tracking-tighter">Delete Invoice</h2>
                        <p className="text-slate-600 dark:text-slate-300 my-4 text-sm font-medium">Are you sure you want to permanently delete the invoice record <strong className="font-semibold">{invoiceToDelete.id}</strong>?<br /><strong className="text-red-600">This action is irreversible.</strong></p>
                        <div className="flex justify-center gap-4 mt-8">
                            <button onClick={() => setInvoiceToDelete(null)} className="bg-slate-200 text-slate-700 font-bold px-6 py-2.5 rounded-xl hover:bg-slate-300 transition text-xs uppercase tracking-widest">Cancel</button>
                            <button onClick={confirmDeleteInvoice} className="bg-red-600 text-white font-bold px-6 py-2.5 rounded-xl hover:bg-red-700 transition text-xs uppercase tracking-widest shadow-lg shadow-red-500/20">Delete Invoice</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default InvoiceManagement;
