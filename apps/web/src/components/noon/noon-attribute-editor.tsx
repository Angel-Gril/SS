
'use client';

import { useRef, useState } from 'react';
import { ListChecks, Plus, Trash2 } from 'lucide-react';
import { noonAttributeCode, type NoonListingInput } from 'shared/noon-listing';
import { noonAttributeSchema, noonCategoryCode, type NoonMode, type NoonAttributeSchema } from 'shared/noon';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Field, selectInput, textArea } from '@/components/catalog-workspace/fields';

type Entry = NoonListingInput['attributes'][number];
type Value = Entry['values'][number];
type Rule = NoonAttributeSchema['attributes'][number];
const copyCodes = ['product_title', 'long_description'];

export function NoonAttributeEditor({ category, mode, values, change }: {
  category: string; mode: NoonMode | 'off'; values: Entry[]; change: (values: Entry[]) => void;
}) {
  const [requirements, setRequirements] = useState<NoonAttributeSchema | null>(null);
  const [ruleSearch, setRuleSearch] = useState('');
  const [ruleScope, setRuleScope] = useState<'all' | 'required' | 'optional'>('all');
  const [draft, setDraft] = useState({ code: '', language: '' as '' | 'en' | 'ar', value: '', unit: '', format: 'text' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [optionSearch, setOptionSearch] = useState('');
  const latest = useRef(category);
  latest.current = category;
  const known = requirements?.attributes.find(row => row.attribute_code === draft.code);
  const shown = requirements?.attributes.filter(rule =>
    (ruleScope === 'all' || rule.is_mandatory === (ruleScope === 'required')) &&
    rule.attribute_code.toLowerCase().includes(ruleSearch.trim().toLowerCase())).slice(0, 50) ?? [];
  const unsupported = (rule: Rule) => ['ATTRIBUTE_TYPE_FILE', 'ATTRIBUTE_TYPE_JSONDICT'].includes(rule.attribute_type);
  const removable = (entry: Entry, index: number) => change(values
    .map(row => row.code === entry.code ? { ...row, values: row.values.filter((_, n) => n !== index) } : row)
    .filter(row => row.values.length));

  function chooseRule(rule: Rule) {
    setError('');
    setOptionSearch('');
    setDraft({
      code: rule.attribute_code, language: rule.is_localizable ? 'en' : '', value: '', unit: '',
      format: rule.attribute_type === 'ATTRIBUTE_TYPE_BOOL' ? 'bool'
        : ['ATTRIBUTE_TYPE_NUMERIC', 'ATTRIBUTE_TYPE_METRIC'].includes(rule.attribute_type) ? 'number' : 'text',
    });
  }
  async function lookup() {
    if (mode === 'off') return;
    const key = noonCategoryCode.safeParse(category);
    if (!key.success) { setError('先填写完整的类目编码，再获取必填项。'); return; }
    setLoading(true); setError(''); setRequirements(null);
    try {
      const res = await api.post<unknown>('/api/noon/preview', { action: 'attributeSchema', mode, category: key.data },
        { timeoutMs: 18_000, redirect: 'error' });
      if (latest.current !== category) return;
      const parsed = noonAttributeSchema.safeParse(res.data);
      if (res.code === 1 && parsed.success && parsed.data.category === key.data) setRequirements(parsed.data);
      else setError(res.msg || '无法读取官方类目规则');
    } catch { if (latest.current === category) setError('无法读取官方类目规则'); }
    finally { setLoading(false); }
  }
  function addValue() {
    const code = draft.code.trim();
    const raw = draft.value.trim();
    if (!noonAttributeCode.safeParse(code).success || copyCodes.includes(code) || !raw) {
      setError('请填完整属性编码和值。标题及长描述在双语内容中填写。'); return;
    }
    if (requirements && !known) { setError('该编码不在当前类目属性中。'); return; }
    if (known && unsupported(known)) { setError('此类属性请在 Noon 后台核对。'); return; }
    if (known?.attribute_type === 'ATTRIBUTE_TYPE_SELECT' && !known.attribute_options.includes(raw)) {
      setError('请选择官方枚举值。'); return;
    }
    const existing = values.find(row => row.code === code);
    if ((existing?.values.length ?? 0) >= 16 || (!existing && values.length >= 60)) { setError('超出草稿属性上限。'); return; }
    if (draft.format === 'number' && (!/^-?\d+(\.\d+)?$/u.test(raw) || !Number.isFinite(Number(raw)))) { setError('请输入十进制数字。'); return; }
    if (draft.format === 'bool' && raw !== 'true' && raw !== 'false') { setError('布尔值请输入 true 或 false。'); return; }
    const parsed: Value = {
      value: draft.format === 'number' ? Number(raw) : draft.format === 'bool' ? raw === 'true' : raw,
      ...(draft.language ? { language: draft.language } : {}),
      ...(draft.unit.trim() ? { unit: draft.unit.trim() } : {}),
    };
    change(existing ? values.map(row => row === existing ? { ...row, values: [...row.values, parsed] } : row)
      : [...values, { code, values: [parsed] }]);
    setDraft(d => ({ ...d, value: '' })); setError('');
  }
  return <section className="min-w-0 space-y-3 border-t pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="text-sm font-semibold">类目属性映射</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">按目标类目选值。来源类目、尺码和包裹数据需要逐项核对。</p></div>
      <Button type="button" size="sm" variant="outline" disabled={mode === 'off' || loading} onClick={() => void lookup()}>
        <ListChecks className="h-4 w-4" />{loading ? '查询中…' : '读取官方类目属性'}
      </Button>
    </div>
    {mode === 'off' && <p className="text-xs text-muted-foreground">当前连接未配置。可以手工填写，正式规则预检前需启用 Noon 官方读取。</p>}
    {requirements && <div className="min-w-0 space-y-2 rounded-lg border px-3 py-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <Field title="搜索官方属性"><Input maxLength={120} value={ruleSearch} onChange={e => setRuleSearch(e.target.value)}/></Field>
        <Field title="属性范围"><select aria-label="属性范围" className={selectInput} value={ruleScope}
          onChange={e => setRuleScope(e.target.value as typeof ruleScope)}>
          <option value="all">必填和可选</option><option value="required">只看必填</option><option value="optional">只看可选</option>
        </select></Field>
      </div>
      <p className="text-xs text-muted-foreground" role="status">
        {requirements.attributes.filter(rule => rule.is_mandatory).length} 项必填 / {requirements.attributes.length} 项 · {mode === 'sandbox' ? '沙箱样本' : '官方目录'}。显示前 {shown.length} 项，使用编码筛选。
      </p>
      <div className="max-h-60 min-w-0 divide-y overflow-auto">
        {shown.map(rule => <div className="flex flex-wrap items-center gap-1.5 py-1 text-xs [overflow-wrap:anywhere]" key={rule.attribute_code}>
          <code className="text-xs">{rule.attribute_code}</code>
          <Badge variant={rule.is_mandatory ? 'warning' : 'secondary'}>{rule.is_mandatory ? '必填' : '可选'}</Badge>
          <Badge variant="secondary">{rule.attribute_type.replace('ATTRIBUTE_TYPE_', '')}</Badge>
          {rule.is_localizable && <Badge variant="outline">英 / 阿</Badge>}
          {rule.hasAdditionalFormat && <Badge variant="outline">额外格式需确认</Badge>}
          {copyCodes.includes(rule.attribute_code) ? <span>从双语内容填写</span> :
            unsupported(rule) ? <span>在 Noon 后台核对</span> : <Button type="button" size="sm" variant="ghost"
              aria-label={'映射 ' + rule.attribute_code} onClick={() => chooseRule(rule)}>映射此项</Button>}
        </div>)}
      </div>
    </div>}
    <div className="grid gap-3 rounded-lg bg-muted/50 p-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field title="属性编码"><Input maxLength={120} value={draft.code} onChange={e => { setOptionSearch(''); setDraft(d => ({ ...d, code: e.target.value, value: '', unit: '' })); }}/></Field>
      <Field title="适用语言"><select aria-label="适用语言" className={selectInput} value={draft.language} onChange={e => setDraft(d => ({ ...d, language: e.target.value as typeof draft.language }))}>
        <option value="">共用</option><option value="en">英语</option><option value="ar">阿拉伯语</option>
      </select></Field>
      <Field title="值类型"><select aria-label="值类型" className={selectInput} value={draft.format} onChange={e => setDraft(d => ({ ...d, format: e.target.value }))}>
        <option value="text">文字、日期或枚举</option><option value="number">数字</option><option value="bool">布尔</option>
      </select></Field>
      <Field title="官方计量单位">
        {known?.attribute_metric_units.length ? <select aria-label="官方计量单位" className={selectInput} value={draft.unit} onChange={e => setDraft(d => ({ ...d, unit: e.target.value }))}>
          <option value="">选择单位</option>{known.attribute_metric_units.map((unit, i) => <option key={i} value={unit}>{unit}</option>)}
        </select> : <Input maxLength={80} value={draft.unit} placeholder="仅计量属性" onChange={e => setDraft(d => ({ ...d, unit: e.target.value }))}/>}
      </Field>
      {known && known.attribute_options.length > 250 && <Field title="筛选官方枚举值" className="sm:col-span-2 lg:col-span-4" help="按已输入的内容匹配，最多展示前 250 个结果。">
        <Input maxLength={100} value={optionSearch} onChange={e => { setOptionSearch(e.target.value); setDraft(d => ({ ...d, value: '' })); }} />
      </Field>}
      <Field title="属性值" className="sm:col-span-2 lg:col-span-4">
        {known?.attribute_options.length ? <select aria-label="属性值" className={selectInput} value={draft.value} onChange={e => setDraft(d => ({ ...d, value: e.target.value }))}>
          <option value="">选择官方枚举值</option>{known.attribute_options.filter(v => v.toLowerCase().includes(optionSearch.trim().toLowerCase())).slice(0, 250).map((option, i) => <option key={i} value={option}>{option}</option>)}
        </select> : <textarea className={textArea + ' min-h-12'} rows={2} dir={draft.language === 'ar' ? 'rtl' : 'auto'} maxLength={3000}
          value={draft.value} onChange={e => setDraft(d => ({ ...d, value: e.target.value }))}/>}
      </Field>
      <Button type="button" size="sm" variant="outline" className="w-fit" onClick={addValue}><Plus className="h-4 w-4" />添加属性值</Button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {values.length > 0 && <ul className="divide-y rounded-lg border">
      {values.flatMap(entry => entry.values.map((row, i) => <li key={entry.code + ':' + i} className="flex flex-wrap items-center justify-between gap-2 p-2 text-xs">
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><code>{entry.code}</code> · {row.language ?? '共用'} · {String(row.value)} {row.unit}</span>
        <Button type="button" variant="ghost" size="sm" aria-label={'移除属性 ' + entry.code} onClick={() => removable(entry, i)}><Trash2 className="h-4 w-4" /></Button>
      </li>))}
    </ul>}
  </section>;
}
