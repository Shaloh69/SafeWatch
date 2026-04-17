// Silences "JSX IntrinsicElements" IDE errors before npm install.
// Once @types/react is installed this file is inert — React's types take precedence.
declare namespace JSX {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  interface IntrinsicElements { [elem: string]: any }
}
