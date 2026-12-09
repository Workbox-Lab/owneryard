declare module "papaparse" {
  export type ParseError = {
    message: string;
    type?: string;
    code?: string;
    row?: number;
  };

  export type ParseConfig = {
    header?: boolean;
    skipEmptyLines?: boolean | "greedy";
    delimiter?: string;
  };

  export type ParseResult<T> = {
    data: T[];
    errors: ParseError[];
    meta: { delimiter: string; fields?: string[] };
  };

  export function parse<T>(input: string, config?: ParseConfig): ParseResult<T>;

  const Papa: { parse: typeof parse };
  export default Papa;
}
