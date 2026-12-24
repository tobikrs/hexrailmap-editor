/** Settings of the build, see `src/ui/operator.ts`. */
interface ImportMetaEnv {
  readonly VITE_CONTACT_NAME?: string;
  readonly VITE_CONTACT_EMAIL?: string;
  readonly VITE_IMPRINT_ADDRESS?: string;
  /** `1`: a released version, see `src/ui/version.ts`. */
  readonly VITE_RELEASE?: string;
}

/** From `package.json`, set by `vite.config.ts`. */
declare const __APP_VERSION__: string;
/** Commit the build was made from, empty without Git. */
declare const __APP_COMMIT__: string;
