import { useCallback, useEffect, useRef, useState } from 'react';
import { studentSearchRequest, toStudentOptions, type StudentOption } from '../lib/student-search';
import { usersApi } from '../services/resources';

/**
 * 学生下拉候选。
 *
 * 打开就有数据：挂载时先拉一份默认名单，用户再输入才改成按关键词搜。
 * 之前是「必须键入两个字符才有结果」，老师打开下拉只看到「暂无数据」。
 */
export function useStudentOptions(enabled = true) {
  const [options, setOptions] = useState<StudentOption[]>([]);
  const [loading, setLoading] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 首次聚焦时若还没拿到数据，补拉一次，避免用户看到空下拉
  const loaded = useRef(false);

  const load = useCallback(async (input: string) => {
    // 空输入走服务端默认名单（打开即有数据），有输入才按关键词搜
    const { q } = studentSearchRequest(input);
    setLoading(true);
    try {
      const rows = await usersApi.searchStudents(q);
      setOptions(toStudentOptions(rows));
      loaded.current = true;
    } catch {
      setOptions([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void load('');
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [enabled, load]);

  const search = useCallback(
    (input: string) => {
      if (!enabled) return;
      if (timer.current) clearTimeout(timer.current);
      // 打字期间不逐字符打接口，250ms 静默后再查
      timer.current = setTimeout(() => {
        void load(input);
      }, 250);
    },
    [enabled, load],
  );

  /** 首次聚焦时兜底：万一挂载那次请求失败了，这里再试一次。 */
  const ensureLoaded = useCallback(() => {
    if (!enabled || loaded.current) return;
    void load('');
  }, [enabled, load]);

  return { options, loading, search, ensureLoaded };
}
