import { Button, Modal, message } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { EmptyState } from './EmptyState';
import { labsApi, uploadsApi } from '../services/resources';
import type { Lab } from '../types/api';

const MAX = 8;

/** 实验室实拍图维护：教师与实验员共用。上传后立即出现在公开主页。 */
export function LabImagesModal(props: {
  open: boolean;
  lab: Lab | null;
  onClose: () => void;
  onOk: () => void;
}) {
  const [images, setImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const lab = props.lab;

  useEffect(() => {
    if (props.open && lab) setImages(lab.images ?? []);
  }, [props.open, lab]);

  async function pickFiles(files: FileList | null) {
    if (!files || !files.length) return;
    const list = Array.from(files);
    if (images.length + list.length > MAX) {
      message.warning(`每个实验室最多 ${MAX} 张，当前已有 ${images.length} 张`);
      return;
    }
    setUploading(true);
    try {
      const urls: string[] = [];
      for (const f of list) {
        const r = await uploadsApi.upload(f);
        urls.push(r.url);
      }
      setImages((prev) => [...prev, ...urls]);
      message.success(`已上传 ${urls.length} 张，点「保存并展示」后生效`);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '上传失败，请确认是 jpg/png/webp 且小于 10MB');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  function moveToFront(i: number) {
    setImages((prev) => {
      const next = [...prev];
      const [item] = next.splice(i, 1);
      next.unshift(item);
      return next;
    });
  }

  async function save() {
    if (!lab) return;
    setSaving(true);
    try {
      await labsApi.setImages(lab.id, images);
      message.success('已保存，公开主页立即展示');
      props.onOk();
      props.onClose();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={`实验室实拍图 · ${lab?.name ?? ''}`}
      open={props.open}
      onCancel={props.onClose}
      onOk={() => void save()}
      okText="保存并展示"
      confirmLoading={saving}
      width={760}
    >
      <p className="meta" style={{ marginTop: 0 }}>
        支持 jpg / png / webp，单张不超过 10MB，每间最多 {MAX} 张。第一张作为主页封面，可点「设为封面」调整。
      </p>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        onChange={(e) => void pickFiles(e.target.files)}
      />
      <Button className="touch" onClick={() => inputRef.current?.click()} loading={uploading}>
        上传照片
      </Button>
      {images.length === 0 ? (
        <EmptyState text="还没有实拍图，上传后访客可在主页看到实验室的样子。" kind="image" />
      ) : (
        <div className="lab-photo-grid">
          {images.map((src, i) => (
            <div className="lab-photo" key={`${src}-${i}`}>
              <img src={src} alt={`${lab?.name ?? '实验室'} 实拍 ${i + 1}`} />
              <div className="lab-photo-actions">
                {i === 0 ? (
                  <span className="lab-photo-cover">封面</span>
                ) : (
                  <Button size="small" onClick={() => moveToFront(i)}>设为封面</Button>
                )}
                <Button size="small" danger onClick={() => setImages((prev) => prev.filter((_, n) => n !== i))}>
                  移除
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
