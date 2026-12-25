import { useQuery } from '@tanstack/react-query';
import { Archive, ArchiveRestore, PencilLine, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { CURRENCIES, parseMinor } from '@axis/commerce-domain';
import type { Movements, ProductDetail } from '@axis/contracts';
import { get } from '../api';
import { count, money, plural } from '../format';
import { MovementRows } from '../inventory/movement-rows';
import { NotFound } from '../pages/not-found';
import {
  Actions,
  fieldError,
  FormError,
  readForm,
  SelectField,
  TextArea,
  TextField,
  useCommand,
} from '../ui/form';
import { Load } from '../ui/load';
import { isMissing } from '../ui/missing';
import { Modal } from '../ui/modal';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { Empty, Failed, Loading, Skeleton, SkeletonRows } from '../ui/states';
import { ArchivedTag } from '../ui/status';
import { Timeline } from '../ui/timeline';
import { announce } from '../ui/toast';

type Variant = ProductDetail['variants'][number];

export default function ProductPage() {
  const { id = '' } = useParams();
  const { workspace, api, can } = useWorkspace();
  const product = useQuery({
    queryKey: ['product', workspace.slug, id],
    queryFn: () => get<ProductDetail>(`${api}/products/${id}`),
    enabled: can('products:read'),
  });
  if (!can('products:read')) return <NoAccess title="Product" what="products" />;
  if (isMissing(product.error)) return <NotFound />;
  if (product.isError && !product.data) {
    return (
      <Failed error={product.error} retry={() => void product.refetch()} what="this product" />
    );
  }
  if (!product.data) {
    return (
      <Loading label="Loading product">
        <Skeleton className="h-9 w-60" />
        <Skeleton className="mt-6 h-72 w-full" />
      </Loading>
    );
  }
  return <Product key={id} product={product.data} />;
}

type Open = { kind: 'details' | 'status' | 'add' } | { kind: 'variant'; variant: Variant } | null;

function Product({ product }: { product: ProductDetail }) {
  const { workspace, api, app, can } = useWorkspace();
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const store = workspace.stores.find((s) => s.slug === product.store.slug);
  const timezone = store?.timezone ?? 'UTC';
  const archived = product.status === 'archived';
  const movements = useQuery({
    queryKey: ['movements', workspace.slug, 'product', product.id],
    queryFn: () =>
      get<Movements>(`${api}/inventory/movements`, {
        store: product.store.slug,
        product: product.id,
        limit: '6',
      }),
    enabled: can('inventory:read'),
  });

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title={product.title}
        mark={archived && <ArchivedTag />}
        back={{ to: `${app}/products?store=${product.store.slug}`, label: 'Products' }}
        detail={`${product.category}. ${product.store.name}, prices in ${product.currency}.`}
      >
        {product.editable && (
          <>
            <button
              type="button"
              className="control max-sm:flex-1"
              onClick={() => setOpen({ kind: 'status' })}
            >
              {archived ? (
                <ArchiveRestore size={15} aria-hidden />
              ) : (
                <Archive size={15} aria-hidden />
              )}
              {archived ? 'Restore' : 'Archive'}
            </button>
            <button
              type="button"
              className="control max-sm:flex-1"
              onClick={() => setOpen({ kind: 'details' })}
            >
              <PencilLine size={15} aria-hidden />
              Edit details
            </button>
          </>
        )}
      </PageHeader>

      {product.store.type === 'imported' && (
        <p className="rounded-control bg-info-tint px-4 py-2.5 text-info">
          Imported from {product.store.name}. Change it in the store it comes from.
        </p>
      )}
      {product.description && <p className="max-w-prose">{product.description}</p>}

      <Panel
        title="Variants"
        aside={
          product.editable &&
          !archived && (
            <button
              type="button"
              className="control control-small"
              onClick={() => setOpen({ kind: 'add' })}
            >
              <Plus size={15} aria-hidden />
              Add variant
            </button>
          )
        }
      >
        <VariantRows
          product={product}
          onEdit={(variant) => setOpen({ kind: 'variant', variant })}
        />
      </Panel>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {can('inventory:read') && (
          <Panel
            title="Stock movements"
            aside={
              <Link
                to={`${app}/inventory/movements?store=${product.store.slug}&product=${product.id}`}
                className="link inline-flex items-center text-[13px] max-sm:min-h-11"
              >
                View all movements
              </Link>
            }
          >
            <Load
              query={movements}
              what="movements"
              skeleton={<SkeletonRows label="Loading movements" />}
            >
              {(data) =>
                data.items.length ? (
                  <MovementRows rows={data.items} timezone={timezone} />
                ) : (
                  <Empty title="No stock yet">
                    {can('inventory:write') ? (
                      <Link
                        className="link"
                        to={`${app}/inventory?store=${product.store.slug}&receive=1`}
                      >
                        Receive stock
                      </Link>
                    ) : (
                      'Movements appear once stock is received.'
                    )}
                  </Empty>
                )
              }
            </Load>
          </Panel>
        )}
        <Panel title="History">
          {product.history.length ? (
            <Timeline entries={product.history} timezone={timezone} />
          ) : (
            <p className="px-5 pb-5 text-muted">Nothing recorded yet.</p>
          )}
        </Panel>
      </div>

      {open?.kind === 'details' && <DetailsDialog product={product} onClose={close} />}
      {open?.kind === 'status' && <StatusDialog product={product} onClose={close} />}
      {open?.kind === 'add' && <VariantDialog product={product} onClose={close} />}
      {open?.kind === 'variant' && (
        <VariantDialog
          product={product}
          variant={product.variants.find((v) => v.id === open.variant.id) ?? open.variant}
          onClose={close}
        />
      )}
    </div>
  );
}

function VariantRows({
  product,
  onEdit,
}: {
  product: ProductDetail;
  onEdit: (variant: Variant) => void;
}) {
  const edit = (variant: Variant) =>
    product.editable && (
      <button
        type="button"
        className="control control-small"
        aria-label={`Edit ${variant.sku}`}
        onClick={() => onEdit(variant)}
      >
        Edit
      </button>
    );
  return (
    <>
      <table className="grid-table hidden sm:table">
        <thead>
          <tr>
            <th scope="col">SKU</th>
            <th scope="col">Variant</th>
            <th scope="col" className="num">
              Price
            </th>
            <th scope="col" className="num">
              On hand
            </th>
            <th scope="col" className="num">
              Reserved
            </th>
            <th scope="col" className="num">
              Available
            </th>
            {product.editable && (
              <th scope="col">
                <span className="sr-only">Change</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {product.variants.map((variant) => (
            <tr key={variant.id}>
              <th scope="row" className="font-semibold whitespace-nowrap">
                {variant.sku}
              </th>
              <td>
                {variant.label ?? 'Standard'}{' '}
                {variant.status === 'archived' && product.status === 'active' && <ArchivedTag />}
              </td>
              <td className="num">{money(variant.priceMinor, product.currency)}</td>
              <td className="num">{count(variant.onHand)}</td>
              <td className="num text-muted">{count(variant.reserved)}</td>
              <td className="num font-semibold">{count(variant.available)}</td>
              {product.editable && <td className="num">{edit(variant)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="sm:hidden">
        {product.variants.map((variant) => (
          <li
            key={variant.id}
            className="flex items-center gap-3 border-t border-line px-4 py-3 tabular-nums"
          >
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                {variant.label ?? 'Standard'}, {money(variant.priceMinor, product.currency)}
              </p>
              <p className="text-[13px] text-muted">{variant.sku}</p>
              <p className="text-[13px] text-muted">
                {count(variant.available)} available, {count(variant.reserved)} reserved
              </p>
              {variant.status === 'archived' && <ArchivedTag />}
            </div>
            {edit(variant)}
          </li>
        ))}
      </ul>
    </>
  );
}

interface DialogProps {
  product: ProductDetail;
  onClose: () => void;
}

function DetailsDialog({ product, onClose }: DialogProps) {
  const { api } = useWorkspace();
  const save = useCommand({
    method: 'PATCH',
    path: `${api}/products/${product.id}`,
    onSuccess: () => {
      announce('Details saved');
      onClose();
    },
  });
  const error = (path: string) => fieldError(save.error, path);
  return (
    <Modal title="Edit details" onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => save.mutate({ ...readForm(event), version: product.version })}
      >
        <TextField
          label="Title"
          name="title"
          maxLength={80}
          defaultValue={product.title}
          error={error('title')}
        />
        <TextField
          label="Category"
          name="category"
          maxLength={40}
          defaultValue={product.category}
          error={error('category')}
        />
        <TextArea
          label="Description"
          name="description"
          maxLength={2000}
          defaultValue={product.description}
          error={error('description')}
        />
        <FormError error={save.error} fields={['title', 'category', 'description']} />
        <Actions submit="Save details" busy={save.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}

function StatusDialog({ product, onClose }: DialogProps) {
  const { api } = useWorkspace();
  const archive = product.status === 'active';
  const change = useCommand({
    path: `${api}/products/${product.id}/status`,
    onSuccess: () => {
      announce(archive ? 'Product archived' : 'Product restored');
      onClose();
    },
  });
  const reserved = product.variants.reduce((sum, v) => sum + v.reserved, 0);
  return (
    <Modal title={`${archive ? 'Archive' : 'Restore'} ${product.title}?`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          change.mutate({ version: product.version, status: archive ? 'archived' : 'active' });
        }}
      >
        <p>
          {archive
            ? 'It can no longer be sold or received. Orders and stock history stay, and you can restore it at any time.'
            : 'It can be sold and received again.'}
          {archive &&
            reserved > 0 &&
            ` ${plural(reserved, 'unit')} held for open orders can still be sent.`}
        </p>
        <FormError error={change.error} />
        <Actions
          submit={archive ? 'Archive' : 'Restore'}
          busy={change.isPending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}

function VariantDialog({ product, variant, onClose }: DialogProps & { variant?: Variant }) {
  const { api } = useWorkspace();
  const [badPrice, setBadPrice] = useState(false);
  const save = useCommand({
    ...(variant
      ? { method: 'PATCH' as const, path: `${api}/variants/${variant.id}` }
      : { path: `${api}/products/${product.id}/variants` }),
    onSuccess: () => {
      announce(variant ? 'Variant saved' : 'Variant added');
      onClose();
    },
  });
  const { exponent } = CURRENCIES[product.currency];
  return (
    <Modal title={variant ? `Edit ${variant.sku}` : 'Add variant'} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          const values = readForm(event);
          const priceMinor = parseMinor(values.price ?? '', product.currency);
          setBadPrice(!priceMinor);
          if (!priceMinor) return;
          const label = values.label || null;
          save.mutate(
            variant
              ? { version: variant.version, label, priceMinor, status: values.status }
              : { sku: values.sku, label, priceMinor },
          );
        }}
      >
        {!variant && (
          <TextField
            label="SKU"
            name="sku"
            maxLength={40}
            hint="Cannot be changed later."
            error={fieldError(save.error, 'sku')}
          />
        )}
        <TextField
          label="Variant name"
          name="label"
          maxLength={40}
          defaultValue={variant?.label ?? ''}
          hint="Leave empty when there is only one version."
          error={fieldError(save.error, 'label')}
        />
        <TextField
          label={`Price (${product.currency})`}
          name="price"
          inputMode="decimal"
          maxLength={12}
          defaultValue={
            variant ? (variant.priceMinor / 10 ** exponent).toFixed(exponent) : undefined
          }
          hint="Applies to new orders. Placed orders keep their price."
          error={
            badPrice ? 'Enter a price such as 24 or 24.50.' : fieldError(save.error, 'priceMinor')
          }
        />
        {variant && (
          <SelectField label="Status" name="status" defaultValue={variant.status}>
            <option value="active">Active</option>
            <option value="archived">Archived, cannot be sold</option>
          </SelectField>
        )}
        <FormError error={save.error} fields={['sku', 'label', 'priceMinor']} />
        <Actions
          submit={variant ? 'Save variant' : 'Add variant'}
          busy={save.isPending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
