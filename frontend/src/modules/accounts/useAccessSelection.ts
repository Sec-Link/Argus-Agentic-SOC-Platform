import { useEffect, useMemo, useState } from 'react'

/** Each selection and reload owns its result, including failed and out-of-order reads. */
export function useAccessSelection<I extends string | number, T>(id: I | undefined, revision: number, load: (id: I) => Promise<T>) {
  const selection = useMemo(() => ({ id, revision }), [id, revision])
  const [result, setResult] = useState<{ selection: typeof selection; data?: T; failed?: boolean }>()
  useEffect(() => {
    if (selection.id === undefined) return
    let current = true
    load(selection.id).then(
      (data) => { if (current) setResult({ selection, data }) },
      () => { if (current) setResult({ selection, failed: true }) },
    )
    return () => { current = false }
  }, [selection, load])
  return result?.selection === selection ? result : undefined
}
