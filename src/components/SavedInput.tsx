import { Input } from './ui';

/** Refresh uncontrolled fields when asynchronous saved values arrive. */
export function SavedInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <Input key={JSON.stringify(props.defaultValue ?? '')} {...props} />;
}

