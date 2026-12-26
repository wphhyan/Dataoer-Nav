import React from 'react';
import { ArrowUp } from 'lucide-react';
import { useI18n } from '../../i18n';

const StreamBackToTopButton: React.FC<{
  visibleRef: React.MutableRefObject<((visible: boolean) => void) | null>;
  onBackToTop: () => void;
}> = React.memo(({ visibleRef, onBackToTop }) => {
  const { t } = useI18n();
  const [visible, setVisible] = React.useState(false);

  React.useEffect(() => {
    visibleRef.current = setVisible;
    return () => {
      visibleRef.current = null;
    };
  }, [visibleRef]);

  if (!visible) return null;

  return (
    <button
      type="button"
      onClick={onBackToTop}
      className="desktop-back-top fixed bottom-16 right-4 z-30 h-9 w-9 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-md text-slate-600 dark:text-slate-300 hover:text-accent hover:border-accent/50 flex items-center justify-center transition-colors duration-150"
      title={t('sidebar.backToTop')}
      aria-label={t('sidebar.backToTop')}
    >
      <ArrowUp size={16} />
    </button>
  );
});

export default StreamBackToTopButton;
