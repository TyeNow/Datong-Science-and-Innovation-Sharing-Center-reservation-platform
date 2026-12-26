import { Button, Checkbox, Modal, Spin, message } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { labsApi } from '../services/resources';
import type { HazardPreset, HazardTemplate, Lab } from '../types/api';

/**
 * 实验室设置：管理员从平台预设的安全隐患清单里逐间勾选（危化品、用电、生物安全……），
 * 也可用快捷模板一次套用。支持单间与批量，保存后公开主页卡片同步标注。
 */
export function LabSettingsModal(props: {
  open: boolean;
  labs: Lab[];
  onClose: () => void;
  onOk: () => void;
}) {
  const { open, labs, onClose, onOk } = props;
  const [presets, setPresets] = useState<HazardPreset[]>([]);
  const [templates, setTemplates] = useState<HazardTemplate[]>([]);
  const [checked, setChecked] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const single = labs.length === 1;

  useEffect(() => {
    if (!open || labs.length === 0) return;
    setChecked(single ? (labs[0].hazards ?? []) : []);
    setLoading(true);
    labsApi
      .hazardPresets()
      .then((r) => {
        setPresets(r.items ?? []);
        setTemplates(r.templates ?? []);
      })
      .catch(() => message.error('安全隐患预设加载失败，请刷新后重试'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, labs]);

  const groups = useMemo(() => {
    const map = new Map<string, HazardPreset[]>();
    presets.forEach((p) => {
      const list = map.get(p.group) ?? [];
      list.push(p);
      map.set(p.group, list);
    });
    return Array.from(map.entries());
  }, [presets]);

  const checkedLabels = useMemo(() => {
    const dict = new Map(presets.map((p) => [p.key, p.label]));
    return checked.map((k) => dict.get(k) ?? k);
  }, [checked, presets]);

  async function save() {
    if (!labs.length) return;
    setSaving(true);
    try {
      await Promise.all(labs.map((l) => labsApi.setHazards(l.id, checked)));
      message.success(single ? '已保存，主页标注已更新' : `已为 ${labs.length} 间实验室保存设置`);
      onOk();
      onClose();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={single ? `实验室设置 · ${labs[0]?.name ?? ''}` : `批量实验室设置 · 已选 ${labs.length} 间`}
      open={open}
      onCancel={onClose}
      onOk={() => void save()}
      okText={single ? '保存并展示' : `应用到 ${labs.length} 间`}
      confirmLoading={saving}
      width={720}
    >
      <p className="meta" style={{ marginTop: 0 }}>
        勾选本实验室存在的安全隐患，保存后公开主页的实验室卡片会同步标注。预设清单由平台统一准备，可随时修改或清空。
      </p>
      {!single ? (
        <p className="muted">
          批量设置会把所选标签统一应用到这 {labs.length} 间实验室，并覆盖它们原有的标注。
        </p>
      ) : null}

      {loading ? (
        <div className="hazard-loading">
          <Spin /> <span className="meta">正在加载预设…</span>
        </div>
      ) : presets.length === 0 ? (
        <div className="hazard-loading">
          <span className="meta">预设清单暂不可用，请关闭后重试。</span>
        </div>
      ) : (
        <>
          <div className="hazard-templates">
            <span className="meta">快捷模板</span>
            {templates.map((t) => (
              <Button key={t.key} size="small" title={t.note} onClick={() => setChecked([...t.hazards])}>
                {t.name}
              </Button>
            ))}
            <Button size="small" onClick={() => setChecked([])}>
              清空
            </Button>
          </div>
          <Checkbox.Group
            className="hazard-check-groups"
            value={checked}
            onChange={(v) => setChecked(v as string[])}
          >
            {groups.map(([group, items]) => (
              <section className="hazard-group" key={group}>
                <h4>{group}</h4>
                <div className="hazard-options">
                  {items.map((p) => (
                    <Checkbox className="hazard-option" key={p.key} value={p.key}>
                      <span className="hazard-option-label">{p.label}</span>
                      <span className="hazard-option-note">{p.note}</span>
                    </Checkbox>
                  ))}
                </div>
              </section>
            ))}
          </Checkbox.Group>
        </>
      )}

      <div className="hazard-summary">
        <strong>已选 {checked.length} 项</strong>
        <span>{checkedLabels.length ? checkedLabels.join(' · ') : '未标注任何安全隐患'}</span>
      </div>
    </Modal>
  );
}
