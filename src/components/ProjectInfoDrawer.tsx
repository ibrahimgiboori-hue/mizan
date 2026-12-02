import { Save } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { t } from '../i18n';
import { Language, ProjectInfo, ProjectMode, ProjectState } from '../types';
import { SlideDrawer } from './ui/ArchitecturalKit';

/** Project details (reference, names, mode, client, site, currency) in a side panel. */
export function ProjectInfoDrawer({
  open,
  state,
  lang,
  onClose,
  onSave,
}: {
  open: boolean;
  state: ProjectState;
  lang: Language;
  onClose: () => void;
  onSave: (info: ProjectInfo) => void;
}) {
  const [infoForm, setInfoForm] = useState<ProjectInfo>(state.projectInfo);
  useEffect(() => {
    if (open) setInfoForm(state.projectInfo);
  }, [open, state.projectInfo]);

  const handleSaveInfo = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(infoForm);
    onClose();
  };

  return (
    <SlideDrawer
      open={open}
      onClose={onClose}
      title={lang === 'ar' ? 'بيانات المشروع' : 'Project details'}
      subtitle={state.projectInfo.quotationRef}
      size="lg"
    >
      <form onSubmit={handleSaveInfo} className="p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t(lang, 'quotationRef')}
            </label>
            <input
              type="text"
              value={infoForm.quotationRef}
              onChange={(e) => setInfoForm({ ...infoForm, quotationRef: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t(lang, 'projectNameAr')}
            </label>
            <input
              type="text"
              value={infoForm.projectNameAr}
              onChange={(e) => setInfoForm({ ...infoForm, projectNameAr: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t(lang, 'projectNameEn')}
            </label>
            <input
              type="text"
              value={infoForm.projectNameEn}
              onChange={(e) => setInfoForm({ ...infoForm, projectNameEn: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t(lang, 'projectMode')}
            </label>
            <select
              value={infoForm.projectMode === 'Labor Only' ? 'Labor Only' : 'Supply & Install'}
              onChange={(e) =>
                setInfoForm({ ...infoForm, projectMode: e.target.value as ProjectMode })
              }
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="Supply & Install">{t(lang, 'modeSupplyInstall')}</option>
              <option value="Labor Only">{t(lang, 'modeLaborOnly')}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t(lang, 'clientName')}
            </label>
            <input
              type="text"
              value={infoForm.clientName}
              onChange={(e) => setInfoForm({ ...infoForm, clientName: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t(lang, 'location')}
            </label>
            <input
              type="text"
              value={infoForm.location}
              onChange={(e) => setInfoForm({ ...infoForm, location: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t(lang, 'siteSupervisor')}
            </label>
            <input
              type="text"
              value={infoForm.siteSupervisor}
              onChange={(e) => setInfoForm({ ...infoForm, siteSupervisor: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t(lang, 'currency')}
            </label>
            <input
              type="text"
              value={infoForm.currency}
              onChange={(e) => setInfoForm({ ...infoForm, currency: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 font-mono-num"
            />
          </div>
        </div>
        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900"
          >
            {lang === 'ar' ? 'إلغاء' : 'Cancel'}
          </button>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{t(lang, 'saveProjectInfo')}</span>
          </button>
        </div>
      </form>
    </SlideDrawer>
  );
}
