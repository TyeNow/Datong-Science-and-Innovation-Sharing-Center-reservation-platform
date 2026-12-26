import { useEffect, useState } from 'react';
import { guideApi } from '../../services/guide';
import {
  PANEL_GUIDES,
  ROLE_GUIDES,
  mergePanelGuides,
  mergeRoleGuides,
  type GuideRole,
  type PanelGuide,
  type RoleGuide,
} from './guide';

interface GuideState {
  panels: Record<string, PanelGuide>;
  roles: Record<GuideRole, RoleGuide>;
  loading: boolean;
}

/**
 * G 组 N1：拉取后台已发布的教程文案并与内置文案合并。
 * 拉取失败就整体回退内置文案——教程挂了也不该挡住工作台本身。
 */
export function useGuideContents(): GuideState {
  const [state, setState] = useState<GuideState>({
    panels: PANEL_GUIDES,
    roles: ROLE_GUIDES,
    loading: true,
  });

  useEffect(() => {
    let alive = true;
    void guideApi
      .published()
      .then((d) => {
        if (!alive) return;
        setState({
          panels: mergePanelGuides(d.panels ?? []),
          roles: mergeRoleGuides(d.roles ?? []),
          loading: false,
        });
      })
      .catch(() => {
        if (!alive) return;
        setState((s) => ({ ...s, loading: false }));
      });
    return () => {
      alive = false;
    };
  }, []);

  return state;
}
