import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import { NIGERIAN_STATES } from '@shared/cart';
import { Field, Input } from '@/components/ui/input';

export interface AddressFormValues {
  fullName: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  landmark?: string;
}

/** Reusable Nigerian address fields (checkout + account address book). */
export function AddressFields({
  register,
  errors,
  prefix = '',
}: {
  register: UseFormRegister<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  errors?: FieldErrors<AddressFormValues>;
  prefix?: string;
}) {
  const n = (k: keyof AddressFormValues) => (prefix ? `${prefix}.${k}` : k);
  const id = (k: string) => `${prefix || 'addr'}-${k}`;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id={id('fullName')} label="Recipient’s full name" error={errors?.fullName?.message}>
        {(a) => <Input {...a} autoComplete="name" {...register(n('fullName'))} />}
      </Field>
      <Field id={id('phone')} label="Phone number" error={errors?.phone?.message} hint="For the delivery rider">
        {(a) => <Input {...a} type="tel" inputMode="tel" autoComplete="tel" {...register(n('phone'))} />}
      </Field>
      <div className="sm:col-span-2">
        <Field id={id('line1')} label="Street address" error={errors?.line1?.message}>
          {(a) => <Input {...a} autoComplete="address-line1" placeholder="House number and street" {...register(n('line1'))} />}
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field id={id('line2')} label="Apartment, suite, estate (optional)" error={errors?.line2?.message}>
          {(a) => <Input {...a} autoComplete="address-line2" {...register(n('line2'))} />}
        </Field>
      </div>
      <Field id={id('city')} label="City / town" error={errors?.city?.message}>
        {(a) => <Input {...a} autoComplete="address-level2" {...register(n('city'))} />}
      </Field>
      <Field id={id('state')} label="State" error={errors?.state?.message}>
        {(a) => (
          <select {...a} autoComplete="address-level1" className="flex h-11 w-full rounded-md border border-input bg-background px-3 text-base sm:text-sm" {...register(n('state'))}>
            <option value="">Choose state</option>
            {NIGERIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        )}
      </Field>
      <div className="sm:col-span-2">
        <Field id={id('landmark')} label="Nearest landmark (optional)" error={errors?.landmark?.message}>
          {(a) => <Input {...a} {...register(n('landmark'))} />}
        </Field>
      </div>
    </div>
  );
}
