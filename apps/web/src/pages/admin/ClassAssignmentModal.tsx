import { Alert, Checkbox, Empty, Modal, Select, Space, Tag, Typography } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { classApi, teacherClassApi } from '../../services/classes';
import { usersApi } from '../../services/resources';
import type { ClassOption, TeacherClassList, UserAccount } from '../../types/api';

/**
 * V2.6.4 · 班级归属设置
 *
 * 两种角色两套语义，不能混：
 *  · 教师 —— 「我带哪几个班」。带班记录是 teacher_classes 的多对多关系，
 *    管理员与教师本人都能改，保存即生效，无需「确认」。
 *  · 学生 —— 「我在哪个班」。学生的归属是单值：users.class_id 指向班级主表。
 */

type Props = {
  item: UserAccount | null;
  onClose: () => void;
  onSaved: () => void;
};

export function ClassAssignmentModal(props: Props) {
  const { item, onClose, onSaved } = props;
  const [options, setOptions] = useState<ClassOption[]>([]);
  const [current, setCurrent] = useState<TeacherClassList | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [headMap, setHeadMap] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const isTeacher = item?.role === 'teacher';

  useEffect(() => {
    if (!item) return;
    setSelected([]);
    setHeadMap({});
    setError('');
    setLoading(true);
    void (async () => {
      try {
        const opts = await classApi.options();
        setOptions(opts);
        if (item.role === 'teacher') {
          const list = await teacherClassApi.list(item.id);
          setCurrent(list);
          setSelected(list.items.map((i) => i.class_id));
          const heads: Record<string, boolean> = {};
          for (const i of list.items) if (i.is_head) heads[i.class_id] = true;
          setHeadMap(heads);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : '班级信息加载失败');
      } finally {
        setLoading(false);
      }
    })();
  }, [item]);

  const optionItems = useMemo(
    () =>
      options.map((o) => ({
        value: o.id,
        label: `${o.name}（${o.grade} · ${o.school_year}）`,
      })),
    [options],
  );

  /** 已选但没在 options 里的（班级被删或不在可选范围），要能看见并提示。 */
  const orphanIds = useMemo(
    () => selected.filter((id) => !options.some((o) => o.id === id)),
    [selected, options],
  );

  async function save() {
    if (!item) return;
    setSaving(true);
    setError('');
    try {
      if (item.role === 'teacher') {
        await teacherClassApi.assign(item.id, selected, headMap);
      } else {
        // 学生的归属是单值：选第一个作为所在班，没选则解除归属
        await usersApi.patch(item.id, { class_id: selected[0] ?? '' });
      }
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={item ? (item.role === 'teacher' ? `任教班级 · ${item.name}` : `所在班级 · ${item.name}`) : ''}
      open={Boolean(item)}
      onCancel={onClose}
      okText="保存"
      confirmLoading={saving}
      onOk={save}
      okButtonProps={{ disabled: loading }}
    >
      {loading ? (
        <Typography.Text type="secondary">正在读取班级信息…</Typography.Text>
      ) : isTeacher ? (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Typography.Text type="secondary">
            选一个老师要带的班，可以多选。带班决定了他能看哪些班的成长画像、哪些班的共建。
          </Typography.Text>

          {options.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有任何班级，先在班级管理里建一个" />
          ) : (
            <Select
              mode="multiple"
              allowClear
              placeholder="选择任教班级"
              value={selected}
              onChange={setSelected}
              options={optionItems}
              style={{ width: '100%' }}
              optionFilterProp="label"
            />
          )}

          {orphanIds.length > 0 ? (
            <Alert
              type="warning"
              showIcon
              message="有已选班级不在当前可选清单里"
              description="它可能已被删除或调整过学年。保存时后端会拒绝，请重新选择。"
            />
          ) : null}

          {selected.length > 0 ? (
            <div>
              <Typography.Text type="secondary">哪些班由他当班主任：</Typography.Text>
              <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                {selected.map((id) => {
                  const opt = options.find((o) => o.id === id);
                  return (
                    <Checkbox
                      key={id}
                      checked={Boolean(headMap[id])}
                      onChange={(e) =>
                        setHeadMap((prev) => ({ ...prev, [id]: e.target.checked }))
                      }
                    >
                      {opt?.name ?? id}
                    </Checkbox>
                  );
                })}
              </div>
            </div>
          ) : null}

          {current && current.items.length > 0 ? (
            <div>
              <Typography.Text type="secondary">当前归属：</Typography.Text>
              <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                {current.items.map((i) => (
                  <Tag key={i.class_id}>
                    {i.class_name}
                    {i.is_head ? ' · 班主任' : ''}
                  </Tag>
                ))}
              </div>
            </div>
          ) : null}
        </Space>
      ) : (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Typography.Text type="secondary">
            学生只属于一个班。这里选定的班级会决定他能看哪个班的画像与共建，也决定老师能不能在「本班学生」里看到他。
          </Typography.Text>
          {options.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有任何班级，先在班级管理里建一个" />
          ) : (
            <Select
              allowClear
              placeholder="选择所在班级"
              value={selected[0] ?? undefined}
              onChange={(v) => setSelected(v ? [v] : [])}
              options={optionItems}
              style={{ width: '100%' }}
              showSearch
              optionFilterProp="label"
            />
          )}
          <Typography.Text type="secondary">
            清空选择即解除班级归属 —— 学生仍可登录，只是暂时不进任何班。
          </Typography.Text>
        </Space>
      )}

      {error ? (
        <Typography.Text type="danger" style={{ display: 'block', marginTop: 12 }}>
          {error}
        </Typography.Text>
      ) : null}
    </Modal>
  );
}
