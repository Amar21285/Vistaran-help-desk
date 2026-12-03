
import React, { useState, useRef } from 'react';
import { Symptom, User, Ticket } from '../../types';
import { downloadSampleWorkbook, getCellValue, parseSpreadsheetFile } from '../../utils/excelImport';

interface DepartmentSettingsProps {
    departments: string[];
    setDepartments: React.Dispatch<React.SetStateAction<string[]>>;
    symptoms: Symptom[];
    setSymptoms: React.Dispatch<React.SetStateAction<Symptom[]>>;
    users: User[];
    tickets: Ticket[];
}

const DepartmentSettings: React.FC<DepartmentSettingsProps> = ({ departments, setDepartments, symptoms, setSymptoms, users, tickets }) => {
    const [selectedDepartment, setSelectedDepartment] = useState<string | null>(departments[0] || null);
    const [newDepartmentName, setNewDepartmentName] = useState('');
    const [newSymptomName, setNewSymptomName] = useState('');
    
    const [deptToDelete, setDeptToDelete] = useState<string | null>(null);
    const [symptomToDelete, setSymptomToDelete] = useState<Symptom | null>(null);
    const [importMessage, setImportMessage] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleDownloadSample = () => {
        const rows = symptoms.length > 0
            ? symptoms.map(s => ({ Department: s.department, Issue: s.name }))
            : [
                { Department: 'IT', Issue: 'Laptop Not Booting' },
                { Department: 'IT', Issue: 'Internet / WiFi Down' },
                { Department: 'Operations', Issue: 'Printer Paper Jam' },
                { Department: 'HR', Issue: 'Attendance Correction' }
            ];
        downloadSampleWorkbook('Vistaran_Departments_Issues_Sample.xlsx', 'Departments_Issues', rows);
    };

    const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;

        try {
            const rows = await parseSpreadsheetFile(file);
            if (rows.length === 0) {
                alert('Uploaded file is empty. Please check the sheet.');
                return;
            }

            const existingDeptMap = new Map(departments.map(d => [d.toLowerCase(), d]));
            const newDepts: string[] = [];
            const newSymptoms: Symptom[] = [];
            const existingSymKeys = new Set(symptoms.map(s => `${s.department.toLowerCase()}::${s.name.toLowerCase()}`));
            let skipped = 0;

            rows.forEach((row, idx) => {
                const rawDept = getCellValue(row, ['Department', 'Dept', 'Department Name', 'Category']) || selectedDepartment || '';
                const rawIssue = getCellValue(row, ['Issue', 'Issues', 'Symptom', 'Symptoms', 'Issue Name', 'Issue Type', 'Problem']);
                const deptTrimmed = rawDept.trim();
                if (!deptTrimmed) return;

                let canonicalDept = existingDeptMap.get(deptTrimmed.toLowerCase());
                if (!canonicalDept) {
                    canonicalDept = deptTrimmed;
                    existingDeptMap.set(deptTrimmed.toLowerCase(), canonicalDept);
                    newDepts.push(canonicalDept);
                }

                if (!rawIssue) return;
                const issueParts = rawIssue.split(/[;\n]/).map(p => p.trim()).filter(Boolean);
                issueParts.forEach((issueName, partIdx) => {
                    const key = `${canonicalDept!.toLowerCase()}::${issueName.toLowerCase()}`;
                    if (existingSymKeys.has(key)) {
                        skipped++;
                        return;
                    }
                    existingSymKeys.add(key);
                    newSymptoms.push({
                        id: `SYM-${Date.now()}-${idx}-${partIdx}`,
                        name: issueName,
                        department: canonicalDept!,
                    });
                });
            });

            if (newDepts.length > 0) {
                setDepartments(prev => [...prev, ...newDepts].sort());
                if (!selectedDepartment) setSelectedDepartment(newDepts[0]);
            }
            if (newSymptoms.length > 0) {
                setSymptoms(prev => [...prev, ...newSymptoms]);
            }

            setImportMessage(`Import complete: ${newDepts.length} new department(s) and ${newSymptoms.length} new issue(s) added${skipped > 0 ? ` (${skipped} duplicates skipped)` : ''}.`);
        } catch (err) {
            console.error('Department/Issue Excel import error:', err);
            alert('Failed to read Excel/CSV file. Please ensure it is a valid .xlsx, .xls, or .csv file.');
        }
    };

    const handleAddDepartment = (e: React.FormEvent) => {
        e.preventDefault();
        if (newDepartmentName && !departments.includes(newDepartmentName)) {
            const updatedDepts = [...departments, newDepartmentName].sort();
            setDepartments(updatedDepts);
            if (!selectedDepartment) {
                setSelectedDepartment(newDepartmentName);
            }
            setNewDepartmentName('');
        } else {
            alert("Department name cannot be empty or already exist.");
        }
    };

    const confirmDeleteDepartment = () => {
        if (!deptToDelete) return;
        
        const isInUse = users.some(u => u.department === deptToDelete) || tickets.some(t => t.department === deptToDelete);
        if (isInUse) {
            alert(`Cannot delete "${deptToDelete}" because it is currently assigned to users or tickets. Please reassign them before deleting.`);
            setDeptToDelete(null);
            return;
        }

        setDepartments(prev => prev.filter(d => d !== deptToDelete));
        setSymptoms(prev => prev.filter(s => s.department !== deptToDelete));
        if (selectedDepartment === deptToDelete) {
            setSelectedDepartment(departments.length > 1 ? departments.filter(d => d !== deptToDelete)[0] : null);
        }
        setDeptToDelete(null);
    };

    const handleAddSymptom = (e: React.FormEvent) => {
        e.preventDefault();
        if (newSymptomName && selectedDepartment) {
            const newSymptom: Symptom = {
                id: `SYM${Date.now()}`,
                name: newSymptomName,
                department: selectedDepartment,
            };
            setSymptoms(prev => [...prev, newSymptom]);
            setNewSymptomName('');
        }
    };

    const confirmDeleteSymptom = () => {
        if (!symptomToDelete) return;
        setSymptoms(prev => prev.filter(s => s.id !== symptomToDelete.id));
        setSymptomToDelete(null);
    };

    return (
        <div className="bg-white dark:bg-slate-800 p-6 rounded-lg shadow-md space-y-6">
             <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
                <div>
                    <h3 className="text-xl font-semibold text-slate-700 dark:text-slate-200">Manage Departments & Issues</h3>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                        Add, edit, or bulk-import departments and issues (symptoms) from Excel / CSV.
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        onChange={handleImportFile}
                        className="hidden"
                    />
                    <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs px-4 py-2.5 rounded-lg shadow transition flex items-center gap-2"
                    >
                        <i className="fas fa-file-excel"></i>
                        Import Excel / CSV
                    </button>
                    <button
                        type="button"
                        onClick={handleDownloadSample}
                        className="bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 font-semibold text-xs px-4 py-2.5 rounded-lg transition flex items-center gap-2"
                    >
                        <i className="fas fa-download"></i>
                        Export / Sample Excel
                    </button>
                </div>
            </div>

            {importMessage && (
                <div className="bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 px-4 py-3 rounded-xl text-xs font-semibold flex justify-between items-center">
                    <span><i className="fas fa-check-circle mr-2"></i>{importMessage}</span>
                    <button onClick={() => setImportMessage(null)} className="text-emerald-600 hover:text-emerald-800 font-bold ml-4">&times;</button>
                </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                {/* Department List */}
                <div className="md:col-span-1 border-r-0 md:border-r md:pr-8 dark:border-slate-700">
                    <h4 className="font-bold text-slate-800 dark:text-slate-100 mb-2">Departments</h4>
                    <div className="space-y-2">
                        {departments.map(dept => (
                            <div key={dept}
                                onClick={() => setSelectedDepartment(dept)}
                                className={`flex justify-between items-center p-3 rounded-lg cursor-pointer transition-colors ${selectedDepartment === dept ? 'bg-primary-light dark:dark:bg-primary-light-dark' : 'hover:bg-slate-100 dark:hover:bg-slate-700'}`}>
                                <span className={`font-semibold ${selectedDepartment === dept ? 'text-primary-light-text dark:dark:text-primary-light-text-dark' : 'text-slate-700 dark:text-slate-200'}`}>{dept}</span>
                                <button
                                    onClick={(e) => { e.stopPropagation(); setDeptToDelete(dept); }}
                                    className="text-slate-400 hover:text-red-500 text-xs p-1" title={`Delete ${dept}`}>
                                    <i className="fas fa-trash"></i>
                                </button>
                            </div>
                        ))}
                    </div>
                     <form onSubmit={handleAddDepartment} className="mt-4 pt-4 border-t dark:border-slate-700">
                        <input
                            type="text"
                            value={newDepartmentName}
                            onChange={(e) => setNewDepartmentName(e.target.value)}
                            placeholder="New department name..."
                            className="w-full p-2 border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-700 text-sm"
                        />
                        <button type="submit" className="mt-2 w-full bg-primary text-white font-semibold text-sm py-2 rounded-lg hover:bg-primary-hover transition">
                            Add Department
                        </button>
                    </form>
                </div>

                {/* Symptom List for Selected Department */}
                <div className="md:col-span-2">
                    {selectedDepartment ? (
                        <div>
                            <h4 className="font-bold text-slate-800 dark:text-slate-100 mb-2">Issues for <span className="text-primary dark:text-primary-dark">{selectedDepartment}</span></h4>
                            <div className="space-y-2">
                                {symptoms.filter(s => s.department === selectedDepartment).map(symptom => (
                                    <div key={symptom.id} className="flex justify-between items-center p-3 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                                        <span className="text-slate-700 dark:text-slate-200 text-sm">{symptom.name}</span>
                                        <button onClick={() => setSymptomToDelete(symptom)} className="text-slate-400 hover:text-red-500 text-xs p-1" title={`Delete ${symptom.name}`}>
                                            <i className="fas fa-trash"></i>
                                        </button>
                                    </div>
                                ))}
                            </div>
                             <form onSubmit={handleAddSymptom} className="mt-4 pt-4 border-t dark:border-slate-700">
                                <input
                                    type="text"
                                    value={newSymptomName}
                                    onChange={(e) => setNewSymptomName(e.target.value)}
                                    placeholder="New issue name..."
                                    className="w-full p-2 border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-700 text-sm"
                                />
                                <button type="submit" className="mt-2 w-full bg-green-600 text-white font-semibold text-sm py-2 rounded-lg hover:bg-green-700 transition">
                                    Add Issue to {selectedDepartment}
                                </button>
                            </form>
                        </div>
                    ) : (
                        <div className="text-center p-8 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                            <p className="text-slate-500 dark:text-slate-400">Select a department to view and manage its issues.</p>
                        </div>
                    )}
                </div>
            </div>

            {/* CONFIRM DELETE DEPT */}
            {deptToDelete && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex justify-center items-center z-[300] p-4 modal-backdrop">
                    <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-2xl p-8 w-full max-w-md text-center modal-content border border-white/10">
                        <div className="text-red-500 mb-4"><i className="fas fa-sitemap fa-3x"></i></div>
                        <h2 className="text-2xl font-black text-slate-800 dark:text-slate-100 uppercase tracking-tighter">Delete Department</h2>
                        <p className="text-slate-600 dark:text-slate-300 my-4 text-sm font-medium">Are you sure you want to permanently delete the department <strong className="font-semibold">{deptToDelete}</strong>?<br />This will also delete all associated issue types.</p>
                        <div className="flex justify-center gap-4 mt-8">
                            <button onClick={() => setDeptToDelete(null)} className="bg-slate-200 text-slate-700 font-bold px-6 py-2.5 rounded-xl hover:bg-slate-300 transition text-xs uppercase tracking-widest">Cancel</button>
                            <button onClick={confirmDeleteDepartment} className="bg-red-600 text-white font-bold px-6 py-2.5 rounded-xl hover:bg-red-700 transition text-xs uppercase tracking-widest shadow-lg shadow-red-500/20">Delete Dept</button>
                        </div>
                    </div>
                </div>
            )}

            {/* CONFIRM DELETE SYMPTOM */}
            {symptomToDelete && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex justify-center items-center z-[300] p-4 modal-backdrop">
                    <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-2xl p-8 w-full max-w-md text-center modal-content border border-white/10">
                        <div className="text-red-500 mb-4"><i className="fas fa-tag fa-3x"></i></div>
                        <h2 className="text-2xl font-black text-slate-800 dark:text-slate-100 uppercase tracking-tighter">Remove Issue Type</h2>
                        <p className="text-slate-600 dark:text-slate-300 my-4 text-sm font-medium">Are you sure you want to remove the issue type <strong className="font-semibold">{symptomToDelete.name}</strong> from the catalog?</p>
                        <div className="flex justify-center gap-4 mt-8">
                            <button onClick={() => setSymptomToDelete(null)} className="bg-slate-200 text-slate-700 font-bold px-6 py-2.5 rounded-xl hover:bg-slate-300 transition text-xs uppercase tracking-widest">Cancel</button>
                            <button onClick={confirmDeleteSymptom} className="bg-red-600 text-white font-bold px-6 py-2.5 rounded-xl hover:bg-red-700 transition text-xs uppercase tracking-widest shadow-lg shadow-red-500/20">Remove Issue</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default DepartmentSettings;
