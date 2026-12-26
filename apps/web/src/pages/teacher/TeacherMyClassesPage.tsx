import { Button, Empty, Select, Space, Spin, Tag, Typography } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { classApi, teacherClassApi } from '../../services/classes';
import type { ClassOption, TeacherClassList } from '../../types/api';

/**
 * V2.6.8 · 教师「我教的班」
 *
 * 带哪些班决定了你在成长工作台能看到哪些班的成长画像与班级共建。
 * 归属随时可改、保存即生效——不再有「确认后锁定」这道门槛。
 * 班主任标记由管理员指派，这里只管选班级。
 */
export function TeacherMyClassesPage() {
  const [list, setList] = useState<TeacherClassList | null>(null);
  const [options, setOptions] = useState<ClassOption[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [mine, opts] = await Promise.all([
        teacherClassApi.list('me'),
        classApi.options().catch(() => [] as ClassOption[]),
      ]);
      setList(mine);
      setOptions(opts);
      setSelected(mine.items.map((i) => i.class_id));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '任教班级加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const items = list?.items ?? [];

  async function saveOwn() {
    setBusy(true);
    setError('');
    try {
      await teacherClassApi.setOwn(selected);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="stack">
        <Spin />
      </div>
    );
  }

  return (
    <div className="stack">
      <h1 className="page-title" style={{ margin: 0 }}>我教的班</h1>
      <p className="muted" style={{ marginTop: 4 }}>
        这里是你带的班级。带哪些班决定了你在成长工作台里能看到哪些班的成长画像与班级共建。
        归属随时可改，保存后立即生效。
      </p>

      {items.length > 0 ? (
        <div className="v2hub-list">
          {items.map((i) => (
            <div className="v2hub-list-row" key={i.class_id}>
              <strong>{i.class_name}</strong>
              {i.grade ? <Tag>{i.grade}</Tag> : null}
              {i.school_year ? <Tag>{i.school_year}</Tag> : null}
              {i.is_head ? <Tag color="blue">班主任</Tag> : null}
            </div>
          ))}
        </div>
      ) : (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            <>
              还没有任教班级。
              <br />
              先联系管理员指派，或在下方直接选你带的班。
            </>
          }
        />
      )}

      <div className="stack">
        <Typography.Text type="secondary">
          选得不对就在这里改，改完点保存立即生效。班主任标记由管理员设置。
        </Typography.Text>
        <Select
          mode="multiple"
          allowClear
          placeholder="选择你任教的班级"
          value={selected}
          onChange={setSelected}
          options={options.map((o) => ({
            value: o.id,
            label: `${o.name}（${o.grade} · ${o.school_year}）`,
          }))}
          optionFilterProp="label"
          style={{ width: '100%', maxWidth: 520 }}
        />
        <Space wrap>
          <Button
            type="primary"
            onClick={() => void saveOwn()}
            loading={busy}
            disabled={selected.length === 0}
          >
            保存任教班级
          </Button>
        </Space>
      </div>

      {error ? (
        <Typography.Text type="danger">{error}</Typography.Text>
      ) : null}
    </div>
  );
}
