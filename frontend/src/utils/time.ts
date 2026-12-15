import dayjs from 'dayjs';

/** Local `YYYY-MM-DD HH:mm:ss` for any ISO / epoch value; fractional seconds and the `T…Z` form are dropped. */
export const formatDateTime = (value?: string | number | Date | null): string => {
  if (value === undefined || value === null || value === '') return '-';
  const dt = dayjs(value);
  return dt.isValid() ? dt.format('YYYY-MM-DD HH:mm:ss') : String(value);
};
