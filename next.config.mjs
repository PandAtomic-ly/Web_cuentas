/** @type {import('next').NextConfig} */
export default {
  // El presupuesto es 200 KB comprimidos en la primera carga. Todo lo que se
  // añada aquí tiene que justificar su peso.
  reactStrictMode: true,
  experimental: { optimizePackageImports: ['@supabase/supabase-js'] },
};
