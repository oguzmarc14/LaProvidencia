import { solicitarApi } from "../../services/api";

export { categorias, apartadosCatalogo, nombreCategoria } from "./categoriasCatalogo";
export const unidades = ["pieza", "metro lineal", "m²"];
export const estados = ["borrador", "publicado", "oculto"];
export const moneda = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
export const enlaceCatalogo = "https://marmolesygranitoslaprovidencia.vercel.app/catalogo";

export const catalogoAdmin = (ruta, method = "GET", datos) => solicitarApi("/api/catalogo/admin" + ruta, {
  method, body: datos === undefined ? undefined : JSON.stringify(datos),
});

export async function catalogoClientes(ruta, opciones) {
  if (ruta !== "/productos") return solicitarApi("/api/catalogo" + ruta, opciones, { usarSesion: false });
  try {
    const datos = await solicitarApi("/api/catalogo/productos/ligero", opciones, { usarSesion: false });
    const base = (import.meta.env.VITE_API_URL || "http://localhost:3000").trim().replace(/\/+$/, "");
    return { ...datos, productos: datos.productos.map(producto => ({
      ...producto,
      imagenes: producto.imagenes.map(imagen => imagen.startsWith("/api/catalogo/") ? base + imagen : imagen),
    })) };
  } catch (error) {
    // Preserve compatibility during independent backend/frontend deployments.
    if (error.status !== 404) throw error;
    return solicitarApi("/api/catalogo/productos", opciones, { usarSesion: false });
  }
}
