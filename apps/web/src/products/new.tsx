import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { parseMinor } from '@axis/commerce-domain';
import type { ProductDetail } from '@axis/contracts';
import { pickStore, useParamsState } from '../ui/filters';
import { fieldError, FormError, readForm, TextArea, TextField, useCommand } from '../ui/form';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { Empty } from '../ui/states';
import { announce } from '../ui/toast';

export default function NewProductPage() {
  const { workspace, api, app, can } = useWorkspace();
  const { get: param } = useParamsState();
  const navigate = useNavigate();
  const [rows, setRows] = useState([0]);
  const [prices, setPrices] = useState<Record<number, string>>({});
  const asked = pickStore(workspace, param('store'));
  const store =
    asked?.type === 'native' ? asked : workspace.stores.find((s) => s.type === 'native');
  const add = useCommand<ProductDetail>({
    path: `${api}/products`,
    onSuccess: (product) => {
      announce('Product added');
      void navigate(`${app}/products/${product.id}`);
    },
  });
  if (!can('products:write')) return <NoAccess title="New product" what="adding products" />;
  if (!store) {
    return (
      <Empty title="No store takes new products">
        Imported stores are read-only. Add products at the source.
      </Empty>
    );
  }
  const error = (path: string) => fieldError(add.error, path);
  const known = [
    'title',
    'category',
    'description',
    ...rows.flatMap((_, i) => ['sku', 'label', 'priceMinor'].map((f) => `variants.${i}.${f}`)),
  ];

  return (
    <form
      noValidate
      className="max-w-3xl space-y-4 sm:space-y-5"
      onSubmit={(event) => {
        const values = readForm(event);
        const wrong: Record<number, string> = {};
        const variants = rows.map((row) => {
          const priceMinor = parseMinor(values[`price-${row}`] ?? '', store.currency);
          if (!priceMinor) wrong[row] = 'Enter a price such as 24 or 24.50.';
          return { sku: values[`sku-${row}`], label: values[`label-${row}`] || null, priceMinor };
        });
        setPrices(wrong);
        if (Object.keys(wrong).length) return;
        const { title, category, description } = values;
        add.mutate({ store: store.slug, title, category, description, variants });
      }}
    >
      <PageHeader
        title="New product"
        back={{ to: `${app}/products?store=${store.slug}`, label: 'Products' }}
        detail={`${store.name}, prices in ${store.currency}.`}
      />
      <Panel title="Details">
        <div className="grid gap-4 px-4 pb-5 sm:grid-cols-2 sm:px-5">
          <TextField label="Title" name="title" maxLength={80} error={error('title')} />
          <TextField label="Category" name="category" maxLength={40} error={error('category')} />
          <TextArea
            className="sm:col-span-2"
            label="Description"
            name="description"
            maxLength={2000}
            hint="Optional."
            error={error('description')}
          />
        </div>
      </Panel>
      <Panel title="Variants">
        <p className="px-4 pb-3 text-muted sm:px-5">
          One line is enough when the product has a single version. SKUs cannot be changed later.
        </p>
        <ul className="border-t border-line">
          {rows.map((row, index) => (
            <li
              key={row}
              className="grid items-start gap-3 border-b border-line px-4 py-4 sm:grid-cols-[1.2fr_1fr_120px_40px] sm:px-5"
            >
              <TextField
                label="SKU"
                name={`sku-${row}`}
                maxLength={40}
                placeholder="MUG-SAND"
                error={error(`variants.${index}.sku`)}
              />
              <TextField
                label="Variant name"
                name={`label-${row}`}
                maxLength={40}
                placeholder="Sand"
                error={error(`variants.${index}.label`)}
              />
              <TextField
                label={`Price (${store.currency})`}
                name={`price-${row}`}
                inputMode="decimal"
                maxLength={12}
                error={prices[row] ?? error(`variants.${index}.priceMinor`)}
              />
              {rows.length > 1 && (
                <button
                  type="button"
                  aria-label={`Remove variant ${index + 1}`}
                  className="control sm:mt-7 sm:size-10 sm:border-0 sm:p-0"
                  onClick={() => setRows(rows.filter((other) => other !== row))}
                >
                  <Trash2 size={17} aria-hidden />
                  <span className="sm:hidden">Remove</span>
                </button>
              )}
            </li>
          ))}
        </ul>
        <div className="px-4 py-3 sm:px-5">
          <button
            type="button"
            className="control control-small"
            disabled={rows.length >= 30}
            onClick={() => setRows([...rows, Math.max(...rows) + 1])}
          >
            <Plus size={15} aria-hidden />
            Add variant
          </button>
        </div>
      </Panel>
      <FormError error={add.error} fields={known} />
      <button
        type="submit"
        className="control control-primary max-sm:w-full"
        disabled={add.isPending}
      >
        {add.isPending ? 'Saving…' : 'Add product'}
      </button>
    </form>
  );
}
