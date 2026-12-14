import React, { useState } from 'react';
import { ArrowDown, X, Check } from 'lucide-react';
import * as XLSX from 'xlsx';
import { LFAMatrix } from '../../types/lfa';
import { getOutputIndicator } from '../../utils/outputIndicators';

interface ExportModalProps {
  matrix: LFAMatrix;
  isOpen: boolean;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({ matrix, isOpen, onClose }) => {
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadSuccess, setDownloadSuccess] = useState(false);

  if (!isOpen) return null;

  // Excel (.xlsx) Workbook Export
  const handleExportExcel = () => {
    setIsDownloading(true);

    setTimeout(() => {
      try {
        const workbook = XLSX.utils.book_new();

        // Sheet 1: Logical Framework (LFA)
        const lfaRows: (string | undefined)[][] = [
          ['Programme Title', matrix.title || matrix.goal || 'Programme Design Framework'],
          ['Programme Goal', matrix.goal || 'N/A'],
          ['Challenge / Context', matrix.challengeStatement || 'N/A'],
          ['Generated On', new Date().toLocaleDateString()],
          [],
          [
            'Hierarchy Level',
            'Narrative Statement / Deliverable',
            'Objectively Verifiable Indicator',
            'Means of Verification',
            'Critical Assumptions & Risks',
          ],
          [
            '1. Goal / Impact',
            matrix.impact?.statement || matrix.goal || '',
            matrix.impact?.indicators || '',
            'State evaluation survey & third-party assessment data',
            matrix.assumptions?.[0] || 'System policy continuity',
          ],
          ...(matrix.outcomes || []).map((o, idx) => [
            `2. Outcome ${idx + 1}`,
            o.statement,
            o.indicator,
            o.meansOfVerification,
            matrix.risks?.[idx]?.risk
              ? `Risk: ${matrix.risks[idx].risk} (Mitigation: ${matrix.risks[idx].mitigation})`
              : '',
          ]),
          ...(matrix.activities || []).map((act, idx) => [
            `3. Activity ${idx + 1}`,
            act.description,
            act.metric || 'Milestone progress targets',
            'District PMU registers & timesheets',
            idx === 0 ? `Resources: ${(matrix.resources || []).join(', ') || 'Standard training & diagnostic materials'}` : '',
          ]),
          ...(matrix.outputs || []).map((op, idx) => [
            `4. Output ${idx + 1}`,
            op.statement,
            getOutputIndicator(op, undefined, 'schools'),
            op.meansOfVerification || 'Delivery receipts, school visit logs & programme dashboards',
            'Vendor delivery timelines adhere to scheduled dates',
          ]),
          ...(matrix.resources && matrix.resources.length > 0
            ? [[
                '5. Inputs / Resources',
                matrix.resources.join(', '),
                'Resources mobilised and available on schedule',
                'Budget utilisation reports & procurement records',
                '',
              ]]
            : []),
          ...(matrix.assumptions || []).map((a, idx) => [
            `6. Assumption ${idx + 1}`,
            a,
            '',
            '',
            '',
          ]),
        ];

        const lfaSheet = XLSX.utils.aoa_to_sheet(lfaRows);
        lfaSheet['!cols'] = [
          { wch: 22 },
          { wch: 48 },
          { wch: 40 },
          { wch: 36 },
          { wch: 38 },
        ];
        XLSX.utils.book_append_sheet(workbook, lfaSheet, 'Logical Framework');

        // Sheet 2: Stakeholder Personas
        const stakeholderRows: string[][] = [
          ['Stakeholder / Delivery Role', 'Core Responsibilities & Cadence'],
          ...(matrix.personas || []).map((p) => [p.role, p.responsibilities]),
        ];
        const stakeholderSheet = XLSX.utils.aoa_to_sheet(stakeholderRows);
        stakeholderSheet['!cols'] = [{ wch: 34 }, { wch: 68 }];
        XLSX.utils.book_append_sheet(workbook, stakeholderSheet, 'Stakeholders');

        const fileName = (matrix.title || 'Programme_Design_LFA').replace(/[\s\W]+/g, '_');
        XLSX.writeFile(workbook, `${fileName}.xlsx`);

        setDownloadSuccess(true);
      } catch (err) {
        console.error('Excel (.xlsx) export error:', err);
      } finally {
        setIsDownloading(false);
        setTimeout(() => setDownloadSuccess(false), 2500);
      }
    }, 250);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-fade-in select-none">
      <div className="bg-white border border-gray-200 text-gray-900 rounded-2xl max-w-md w-full p-6 shadow-2xl relative">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <ArrowDown className="w-4 h-4 stroke-[2.2]" />
            </div>
            <div>
              <h3 className="font-semibold text-gray-900 text-sm">Download Programme Design</h3>
              <p className="text-[11px] text-gray-500">Export your complete LFA as an Excel (.xlsx) workbook</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Single Excel (.xlsx) Card */}
        <div className="my-5">
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={isDownloading}
            className={`w-full p-4 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-3.5 group disabled:opacity-75 disabled:cursor-wait ${
              downloadSuccess
                ? 'bg-emerald-50/70 border-emerald-400'
                : 'bg-white border-emerald-200 hover:border-emerald-400 hover:bg-emerald-50/20 shadow-2xs'
            }`}
          >
            <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 font-bold text-[10.5px] tracking-tight group-hover:scale-105 transition-transform">
              .XLSX
            </div>
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold text-gray-900">Excel Workbook</div>
              <div className="text-[11.5px] text-gray-500 mt-1 leading-relaxed">
                Multi-sheet Microsoft Excel workbook containing your complete Logical Framework Matrix, Outcomes, Activities, Outputs, and Stakeholder Personas.
              </div>
            </div>
          </button>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 pt-3.5 border-t border-gray-100">
          <div className="flex items-center gap-1.5 text-emerald-700 font-medium text-[11px]">
            <Check className="w-3.5 h-3.5 stroke-[2.4] shrink-0" />
            <span>100% Client-side export</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-xs font-medium text-gray-700 transition-colors cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={isDownloading}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer active:scale-[0.98] disabled:opacity-70 disabled:cursor-wait"
            >
              {isDownloading ? (
                <span>Generating (.xlsx)...</span>
              ) : downloadSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5 stroke-[2.4]" />
                  <span>Downloaded (.xlsx)</span>
                </>
              ) : (
                <>
                  <ArrowDown className="w-3.5 h-3.5 stroke-[2.2]" />
                  <span>Download Excel (.xlsx)</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
