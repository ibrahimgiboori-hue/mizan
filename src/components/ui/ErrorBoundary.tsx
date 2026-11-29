import React from 'react';
import { buildBackupBlob, downloadBlob, readRawWorkspaceForRescue } from '../../utils/storage';
import { toLocalDateString } from '../../utils/date';

interface State {
  error: Error | null;
  backupNotice: string | null;
}

/**
 * Last line of defence: if any screen crashes, the user's data is untouched
 * in storage. This screen explains that and offers a one-click backup
 * download before reloading.
 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null, backupNotice: null };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[Mizan] UI crash', error, info.componentStack);
  }

  private async downloadBackup() {
    const ws = await readRawWorkspaceForRescue();
    if (!ws) {
      this.setState({ backupNotice: 'لم يتم العثور على بيانات محفوظة / No saved data found' });
      return;
    }
    downloadBlob(buildBackupBlob(ws), `mizan-backup-${toLocalDateString(new Date())}.json`);
    this.setState({ backupNotice: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div dir="rtl" className="min-h-screen flex items-center justify-center p-6 bg-slate-50">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h1 className="text-lg font-bold text-slate-900">حدث خطأ غير متوقع في الشاشة</h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            بياناتك محفوظة ولم تتأثر. ننصح بتنزيل نسخة احتياطية الآن ثم إعادة تحميل البرنامج.
          </p>
          <p className="text-xs text-slate-500" dir="ltr">
            Your data is safe in storage. Download a backup, then reload.
          </p>
          <pre className="text-[11px] text-red-800 bg-red-50 border border-red-200 rounded-lg p-3 overflow-auto max-h-32" dir="ltr">
            {this.state.error.message}
          </pre>
          {this.state.backupNotice && (
            <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              {this.state.backupNotice}
            </div>
          )}
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => this.downloadBackup()}
              className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
            >
              تنزيل نسخة احتياطية
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 border border-slate-300 hover:bg-slate-200 rounded-lg"
            >
              إعادة تحميل البرنامج
            </button>
          </div>
        </div>
      </div>
    );
  }
}
