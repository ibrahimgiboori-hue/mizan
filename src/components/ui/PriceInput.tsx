import React from 'react';
import { exclFromIncl, inclUnitPrice } from '../../utils/calculations';
import { NumberInput } from './NumberInput';

type PriceInputProps = Omit<React.ComponentProps<typeof NumberInput>, 'value' | 'onChange'> & {
  /** Stored net unit price */
  valueExcl: number;
  /** Receives the net unit price for the inclusive price typed */
  onChangeExcl: (excl: number) => void;
  vatRate: number;
};

/** Prices are typed VAT-inclusive (e.g. 115); the net price (100) is what is stored. */
export function PriceInput({ valueExcl, onChangeExcl, vatRate, ...rest }: PriceInputProps) {
  const shown = valueExcl > 0 ? inclUnitPrice(valueExcl, vatRate) : '';
  return (
    <NumberInput
      {...rest}
      value={shown}
      onChange={(e) => {
        const incl = Number(e.target.value) || 0;
        onChangeExcl(incl > 0 ? exclFromIncl(incl, vatRate) : 0);
      }}
    />
  );
}
