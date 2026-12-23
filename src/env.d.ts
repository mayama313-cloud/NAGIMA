declare module "virtual:audio-files" {
  export const local: boolean;
  const files: { generated: string; free: string; credit: unknown }[];
  export default files;
}
