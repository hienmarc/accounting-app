import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

export function useLocalStorageState<T>(
  key: string,
  initialValue: T,
  isValue: (value: unknown) => value is T,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState(initialValue);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem(key);
    if (stored === null) {
      setValue(initialValue);
    } else {
      let parsed: unknown;
      try {
        parsed = JSON.parse(stored);
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        window.localStorage.removeItem(key);
        parsed = undefined;
      }
      setValue(isValue(parsed) ? parsed : initialValue);
    }
    setLoadedKey(key);
  }, [key, isValue]);

  useEffect(() => {
    if (loadedKey === key) {
      window.localStorage.setItem(key, JSON.stringify(value));
    }
  }, [key, loadedKey, value]);

  return [value, setValue];
}
