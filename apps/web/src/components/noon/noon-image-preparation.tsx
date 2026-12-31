
'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Download, ImagePlus, Loader2, WandSparkles } from 'lucide-react';
import {
  isNoonImageLoopbackOrigin, NOON_IMAGE_BATCH_BYTES, NOON_IMAGE_INPUT_BYTES, NOON_IMAGE_MAX_FILES,
  NOON_IMAGE_OUTPUT_BYTES, NOON_IMAGE_PREPARE_PATH, noonImageMime, noonImageSizes,
  type NoonImageFit, type NoonImageMime, type NoonImageShape, type PreparedNoonImage,
} from 'shared/noon-image-preparation';
import { Button } from '@/components/ui/button';
import { Field, selectInput } from '@/components/catalog-workspace/fields';
import { api, apiRequestUrl } from '@/lib/api';

type Source = { file: File; mime: NoonImageMime };
type Result = { type: 'queued' } | { type: 'working' } | { type: 'failed'; message: string }
  | { type: 'ready'; objectUrl: string; filename: string; dimensions: string; bytes: number };
const formats = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
} as const;
const shapeLabel = { square: '方形 1200 × 1200', portrait: '竖图 1200 × 1500' };

function onlyLocal() {
  try {
    const target = new URL(apiRequestUrl(NOON_IMAGE_PREPARE_PATH));
    return isNoonImageLoopbackOrigin(window.location.origin) && isNoonImageLoopbackOrigin(target.origin)
      && target.pathname === NOON_IMAGE_PREPARE_PATH && !target.username && !target.password && !target.search && !target.hash;
  } catch {
    return false;
  }
}

function chooseMime(file: File): NoonImageMime | null {
  const ext = /\.([a-z]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? '';
  const fallback = Object.prototype.hasOwnProperty.call(formats, ext) ? formats[ext as keyof typeof formats] : undefined;
  const checked = noonImageMime.safeParse(file.type || fallback);
  return checked.success ? checked.data : null;
}

function fileAsBase64(file: File, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const reader = new FileReader();
    const stop = () => reader.abort();
    signal.addEventListener('abort', stop, { once: true });
    reader.addEventListener('loadend', () => signal.removeEventListener('abort', stop), { once: true });
    reader.onload = () => {
      if (typeof reader.result !== 'string' || !reader.result.includes(';base64,')) {
        reject(new Error('未能读取原图'));
        return;
      }
      resolve(reader.result.split(',', 2)[1]!);
    };
    reader.onerror = () => reject(new Error('未能读取原图'));
    reader.onabort = () => reject(signal.reason);
    reader.readAsDataURL(file);
  });
}

function previewUrl(data: PreparedNoonImage, shape: NoonImageShape) {
  const expected = noonImageSizes[shape];
  if (data.mime !== 'image/jpeg' || data.width !== expected.width || data.height !== expected.height
    || !Number.isSafeInteger(data.sourceWidth) || !Number.isSafeInteger(data.sourceHeight)
    || data.sourceWidth < 1 || data.sourceHeight < 1
    || !Number.isSafeInteger(data.bytes) || data.bytes < 1 || data.bytes > NOON_IMAGE_OUTPUT_BYTES
    || typeof data.data !== 'string' || data.data.length !== Math.ceil(data.bytes / 3) * 4) throw new Error('无效的处理结果');
  const decoded = Uint8Array.from(atob(data.data), value => value.charCodeAt(0));
  if (decoded.length !== data.bytes || decoded[0] !== 255 || decoded[1] !== 216 || decoded[2] !== 255) {
    throw new Error('无效的处理结果');
  }
  return URL.createObjectURL(new Blob([decoded], { type: 'image/jpeg' }));
}

export function NoonImagePreparation({ disabled = false }: { disabled?: boolean }) {
  const [isLocal, setIsLocal] = useState(false);
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<Source[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [shape, setShape] = useState<NoonImageShape>('square');
  const [fit, setFit] = useState<NoonImageFit>('pad');
  const [working, setWorking] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const previewUrls = useRef(new Set<string>());
  const filePicker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setIsLocal(onlyLocal());
    return () => {
      controller.current?.abort();
      for (const url of previewUrls.current) URL.revokeObjectURL(url);
      previewUrls.current.clear();
    };
  }, []);

  function clearPreviews(source: Source[]) {
    for (const url of previewUrls.current) URL.revokeObjectURL(url);
    previewUrls.current.clear();
    setResults(source.map(() => ({ type: 'queued' })));
    setFeedback('');
  }

  function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.currentTarget.files ?? []);
    setError('');
    if (!picked.length) {
      setFiles([]);
      clearPreviews([]);
      return;
    }
    if (picked.length > NOON_IMAGE_MAX_FILES || picked.reduce((sum, file) => sum + file.size, 0) > NOON_IMAGE_BATCH_BYTES) {
      event.currentTarget.value = '';
      setFiles([]);
      clearPreviews([]);
      setError('每次可选最多 8 张，总大小不能超过 24 MiB。');
      return;
    }
    const valid: Source[] = [];
    for (const file of picked) {
      const mime = chooseMime(file);
      if (!mime || !file.size || file.size > NOON_IMAGE_INPUT_BYTES) {
        event.currentTarget.value = '';
        setFiles([]);
        clearPreviews([]);
        setError('请只选择非空的 JPG、PNG 或 WebP 文件，每张不超过 5 MiB。');
        return;
      }
      valid.push({ file, mime });
    }
    setFiles(valid);
    clearPreviews(valid);
  }

  function replace(index: number, result: Result) {
    setResults(previous => previous.map((row, position) => position === index ? result : row));
  }

  async function prepare() {
    if (!files.length || disabled || controller.current) return;
    if (!onlyLocal()) {
      setError('本机图片处理需要本地 ERP，文件没有发送。');
      return;
    }
    const current = new AbortController();
    const signal = current.signal;
    controller.current = current;
    clearPreviews(files);
    setWorking(true);
    setError('');
    let succeeded = 0;
    try {
      for (const [index, source] of files.entries()) {
        if (signal.aborted) break;
        replace(index, { type: 'working' });
        try {
          const data = await fileAsBase64(source.file, signal);
          if (signal.aborted) break;
          const response = await api.post<PreparedNoonImage>(NOON_IMAGE_PREPARE_PATH, {
            shape, fit, data, mime: source.mime,
          }, {
            signal, timeoutMs: 12_000, noAuthRedirect: true, redirect: 'error', cache: 'no-store',
          });
          if (signal.aborted) break;
          if (response.code !== 1 || !response.data) {
            replace(index, { type: 'failed', message: response.msg || '处理失败，请检查文件。' });
            continue;
          }
          const objectUrl = previewUrl(response.data, shape);
          previewUrls.current.add(objectUrl);
          const { width, height, sourceWidth, sourceHeight, bytes } = response.data;
          replace(index, {
            type: 'ready', objectUrl, bytes, filename: 'noon-' + shape + '-' + (index + 1) + '.jpg',
            dimensions: sourceWidth + ' × ' + sourceHeight + ' → ' + width + ' × ' + height,
          });
          succeeded++;
        } catch {
          if (signal.aborted) break;
          replace(index, { type: 'failed', message: '处理未完成，请检查文件完整性或本机连接。' });
        }
      }
      if (!signal.aborted) setFeedback('已生成 ' + succeeded + ' 张，' + (files.length - succeeded) + ' 张未完成。');
    } finally {
      if (controller.current === current) {
        controller.current = null;
        if (!signal.aborted) setWorking(false);
      }
    }
  }

  function cancel() {
    controller.current?.abort();
    controller.current = null;
    setWorking(false);
    setResults(previous => previous.map(row => row.type === 'working'
      ? { type: 'failed', message: '已取消本次预览。' } : row));
    setFeedback('已取消剩余图片。已生成的图片仍可下载。');
  }

  function reset() {
    if (filePicker.current) filePicker.current.value = '';
    setFiles([]);
    clearPreviews([]);
    setError('');
  }

  return <section className="min-w-0 space-y-3 rounded-lg border bg-muted/30 p-3 sm:p-4" aria-labelledby="noon-image-preparation-heading">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div className="space-y-1">
        <h3 id="noon-image-preparation-heading" className="flex items-center gap-2 text-sm font-semibold">
          <ImagePlus className="h-4 w-4" aria-hidden />图片整理
        </h3>
        <p className="text-xs leading-5 text-muted-foreground">处理后可预览并下载 JPG。图片只交给本机 ERP 处理。</p>
      </div>
      <Button type="button" variant="outline" size="sm" disabled={disabled || working} aria-expanded={open}
        onClick={() => setOpen(value => !value)}>{open ? '收起图片整理' : '打开图片整理'}</Button>
    </header>
    {open && !isLocal && <p className="text-sm text-muted-foreground">当前页面未连接本地 ERP。请在本机工作台打开此功能。</p>}
    {open && isLocal && <>
      <fieldset disabled={working || disabled} className="min-w-0 space-y-3">
        <Field title="原图文件" help="JPG、PNG 或 WebP。最多 8 张，每张不超过 5 MiB，总大小不超过 24 MiB。">
          <input ref={filePicker} type="file" aria-label="原图文件" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple
            className="block w-full min-w-0 max-w-full rounded-md border border-input bg-background text-xs focus-visible:ring-2 focus-visible:ring-ring file:mr-2 file:border-0 file:bg-muted file:px-3 file:py-2 file:text-foreground"
            onChange={chooseFiles} />
        </Field>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <Field title="画幅">
            <select aria-label="画幅" className={selectInput} value={shape} onChange={event => {
              setShape(event.target.value === 'portrait' ? 'portrait' : 'square');
              clearPreviews(files);
            }}>
              <option value="square">{shapeLabel.square}</option>
              <option value="portrait">{shapeLabel.portrait}</option>
            </select>
          </Field>
          <Field title="处理方式">
            <select aria-label="处理方式" className={selectInput} value={fit} onChange={event => {
              setFit(event.target.value === 'crop' ? 'crop' : 'pad');
              clearPreviews(files);
            }}>
              <option value="pad">白底留白 · 完整保留画面</option>
              <option value="crop">居中裁切 · 填满画幅</option>
            </select>
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={!files.length || working || disabled} onClick={() => void prepare()}>
            <WandSparkles className="h-3.5 w-3.5" />处理并预览
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={!files.length || working || disabled} onClick={reset}>清空图片</Button>
        </div>
      </fieldset>
      {working && <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />正在按顺序处理图片
        </p>
        <Button type="button" variant="outline" size="sm" onClick={cancel}>取消剩余处理</Button>
      </div>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {feedback && <p role="status" className="text-xs text-muted-foreground">{feedback}</p>}
      {files.length > 0 && <ul className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {files.map(({ file }, index) => {
          const result = results[index];
          return <li key={index} className="min-w-0 space-y-2 rounded-md border bg-card p-2.5">
            <p className="text-xs font-medium [overflow-wrap:anywhere]" title={file.name}>{file.name}</p>
            {result?.type === 'ready' ? <>
              <img src={result.objectUrl} alt={'处理后的第 ' + (index + 1) + ' 张商品图片'} loading="lazy"
                className="max-h-64 w-full rounded border bg-white object-contain" />
              <p className="text-xs text-muted-foreground">{result.dimensions} · {Math.ceil(result.bytes / 1024)} KiB</p>
              <Button asChild size="sm" variant="outline">
                <a href={result.objectUrl} download={result.filename}><Download className="h-3.5 w-3.5" />下载第 {index + 1} 张 JPG</a>
              </Button>
            </> : result?.type === 'failed' ? <p className="text-xs leading-5 text-destructive">{result.message}</p>
              : <p className="text-xs text-muted-foreground">{result?.type === 'working' ? '处理中…' : '等待处理'}</p>}
          </li>;
        })}
      </ul>}
      <p className="text-xs leading-5 text-muted-foreground">
        两种画幅可用于整理版式，实际刊登仍需核对站点与类目要求。下载后将确认有使用权的图片放到可公开访问的存储，再填入刊登图片地址。处理结果不会自动写入草稿，离开当前编辑区前请先下载。
      </p>
    </>}
  </section>;
}
