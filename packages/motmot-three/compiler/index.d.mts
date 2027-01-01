/** Compile an ESM source string, or read the source from file if omitted. */
export function lower(
  file: string,
  source?: string
): Promise<{
  contents: string;
  programs: string[];
}>;

export function transformPlugin(): {
  name: string;
  setup(build: {
    onLoad(
      options: { filter: RegExp; namespace: string },
      callback: (args: { path: string }) => Promise<
        | {
            contents: string;
            loader: 'ts' | 'tsx' | 'js' | 'jsx';
          }
        | undefined
      >
    ): void;
  }): void;
};

export function kinyoTransforms(): {
  name: string;
  enforce: 'pre';
  transform(source: string, id: string): Promise<{ code: string; map: null } | undefined>;
};

export { kinyoTransforms as motmotTransforms };
