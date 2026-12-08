const express = require("express");
const { Producto, Acceso } = require("../models/Catalogo");
const { autenticar, soloAdmin } = require("../middleware/autenticacion");

const router = express.Router();
const admin = express.Router();
const accesoId = "catalogo";
const campos = "nombre categoria caracteristicas medidas material presentacion acabados precioDesde precio unidad imagenes";

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
router.use(express.json({ limit: "5mb" }));
router.use("/admin", autenticar, soloAdmin, admin);

admin.get("/configuracion", async (req, res) => {
  const acceso = await Acceso.findById(accesoId).select("whatsapp").lean();
  res.json({ whatsapp: acceso?.whatsapp || "" });
});

admin.put("/configuracion", async (req, res) => {
  const { whatsapp } = req.body || {};
  if (typeof whatsapp !== "string" || !/^(?:[1-9]\d{7,14})?$/.test(whatsapp)) {
    return res.status(400).json({ mensaje: "Ingresa un WhatsApp con código de país, sin espacios." });
  }
  await Acceso.updateOne({ _id: accesoId }, { whatsapp }, { upsert: true });
  res.json({ whatsapp });
});

admin.get("/productos", async (req, res) => {
  res.json({ productos: await Producto.find().sort({ updatedAt: -1 }).lean() });
});

async function guardarProducto(req, res) {
  const { nombre, categoria, caracteristicas, medidas, precio, unidad, estado, imagenes, material, presentacion, acabados, precioDesde } = req.body || {};
  if (![nombre, categoria, caracteristicas, medidas, unidad, estado].every((valor) => typeof valor === "string") ||
      [material, presentacion, acabados].some(valor => valor !== undefined && typeof valor !== "string") ||
      (precioDesde !== undefined && typeof precioDesde !== "boolean") ||
      typeof precio !== "number" || !Number.isFinite(precio) || !Array.isArray(imagenes) ||
      imagenes.some((imagen) => typeof imagen !== "string")) {
    return res.status(400).json({ mensaje: "Revisa el precio y las imágenes." });
  }
  if (estado === "publicado" && !imagenes.length) {
    return res.status(400).json({ mensaje: "Agrega al menos una foto antes de publicar." });
  }
  const datos = { nombre, categoria, caracteristicas, medidas, precio, unidad, estado, imagenes, material, presentacion, acabados, precioDesde };
  const id = req.params.id;
  if (id && !/^[a-f0-9]{24}$/i.test(id)) return res.status(400).json({ mensaje: "Producto inválido." });
  try {
    const producto = id
      ? await Producto.findByIdAndUpdate(id, datos, { returnDocument: "after", runValidators: true })
      : await Producto.create(datos);
    if (!producto) return res.status(404).json({ mensaje: "Producto no encontrado." });
    res.status(id ? 200 : 201).json({ producto });
  } catch (error) {
    if (error.name !== "ValidationError") throw error;
    res.status(400).json({ mensaje: "Revisa los campos. Puedes subir hasta 8 fotos JPG, PNG o WebP de 400 KB cada una." });
  }
}
admin.post("/productos", guardarProducto);
admin.put("/productos/:id", guardarProducto);
admin.delete("/productos/:id", async (req, res) => {
  const { id } = req.params;
  if (!/^[a-f0-9]{24}$/i.test(id)) return res.status(400).json({ mensaje: "Producto inválido." });
  const resultado = await Producto.deleteOne({ _id: id });
  if (!resultado.deletedCount) return res.status(404).json({ mensaje: "Producto no encontrado." });
  res.json({ mensaje: "Producto eliminado." });
});

// Lightweight public catalog: image bytes are requested separately by the browser.
router.get("/productos/ligero", async (req, res) => {
  const proyeccion = Object.fromEntries(campos.split(" ").filter(c => c !== "imagenes").map(c => [c, 1]));
  proyeccion.totalImagenes = { $size: { $ifNull: ["$imagenes", []] } };
  const [productos, acceso] = await Promise.all([
    Producto.aggregate([{ $match: { estado: "publicado" } }, { $sort: { categoria: 1, nombre: 1 } }, { $project: proyeccion }]),
    Acceso.findById(accesoId).select("whatsapp").lean(),
  ]);
  res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=30");
  res.json({ productos: productos.map(({ totalImagenes, ...producto }) => ({
    ...producto, imagenes: Array.from({ length: totalImagenes }, (_, i) => `/api/catalogo/productos/${producto._id}/imagenes/${i}`),
  })), whatsapp: acceso?.whatsapp || "" });
});

router.get("/productos/:id/imagenes/:indice", async (req, res) => {
  const { id, indice } = req.params;
  if (!/^[a-f0-9]{24}$/i.test(id) || !/^[0-7]$/.test(indice)) return res.sendStatus(404);
  const producto = await Producto.findOne({ _id: id, estado: "publicado" })
    .select({ imagenes: { $slice: [Number(indice), 1] } }).lean();
  const foto = producto?.imagenes?.[0];
  const partes = typeof foto === "string" && /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(foto);
  if (!partes) return res.sendStatus(404);
  res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=30");
  res.set("X-Content-Type-Options", "nosniff");
  res.type("image/" + partes[1]).send(Buffer.from(partes[2], "base64"));
});

router.get("/productos", async (req, res) => {
  const [productos, acceso] = await Promise.all([
    Producto.find({ estado: "publicado" }).select(campos).sort({ categoria: 1, nombre: 1 }).lean(),
    Acceso.findById(accesoId).select("whatsapp").lean(),
  ]);
  // Only the anonymous published catalog may be cached; admin and errors remain no-store.
  res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=30");
  res.json({ productos, whatsapp: acceso?.whatsapp || "" });
});

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.type === "entity.too.large") {
    return res.status(413).json({ mensaje: "Las fotos superan el tamaño permitido." });
  }
  if (error.type === "entity.parse.failed") {
    return res.status(400).json({ mensaje: "La solicitud no contiene JSON válido." });
  }
  console.error(error);
  res.status(500).json({ mensaje: "No se pudo completar la solicitud del catálogo." });
});

module.exports = router;
