import { useState } from 'react';
import type { LinkRoute } from '../types';
import { useDialog } from '../components/ui/DialogProvider';
import { useI18n } from '../i18n';
import { generateId } from '../utils/id';
import { MAX_LINK_ROUTES } from '../utils/linkRoutes';

export function useLinkRoutes() {
  const { t } = useI18n();
  const { notify } = useDialog();
  const [routes, setRoutes] = useState<LinkRoute[]>([]);
  const [showRoutesEditor, setShowRoutesEditor] = useState(false);
  const handleAddRouteRow = (presetName = '') => {
    if (routes.length >= MAX_LINK_ROUTES) {
      notify(t('linkModal.maxRoutes', { max: MAX_LINK_ROUTES }), 'warning');
      return;
    }
    setShowRoutesEditor(true);
    setRoutes((prev) => [
      ...prev,
      { id: generateId(), name: presetName, url: '' }
    ]);
  };

  const handleUpdateRouteRow = (routeId: string, field: 'name' | 'url', value: string) => {
    setRoutes((prev) => prev.map((r) => (r.id === routeId ? { ...r, [field]: value } : r)));
  };

  const handleRemoveRouteRow = (routeId: string) => {
    setRoutes((prev) => prev.filter((r) => r.id !== routeId));
  };
  return { routes, setRoutes, showRoutesEditor, setShowRoutesEditor,
    handleAddRouteRow, handleUpdateRouteRow, handleRemoveRouteRow };
}
