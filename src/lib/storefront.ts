import type { RowDataPacket } from 'mysql2/promise';
import { ensureSchemaColumns, pool } from './db';
import { site, type GasBrand } from '../data/site';

export interface StoreShowcaseItem {
  label: string;
  name: string;
  price: string;
  originalPrice?: string;
  hasOffer?: boolean;
  offerEndsAt?: string | null;
  img: string;
  alt: string;
  msg: string;
}

export interface StoreShowcase {
  id: string;
  title: string;
  imgClass: string;
  frameClass: string;
  brands: StoreShowcaseItem[];
}

export interface StorePublicidad {
  id: number;
  titulo: string;
  enlace: string | null;
  imgUrl: string;
}

export interface StoreData {
  whatsappNumber: string;
  phoneNumber: string;
  brands: GasBrand[];
  showcases: StoreShowcase[];
  publicidad: StorePublicidad | null;
}

function formatSoles(val: number | string): string {
  const n = Number(val);
  return `S/ ${Number.isFinite(n) ? n.toFixed(2) : '0.00'}`;
}

export async function getStoreData(): Promise<StoreData> {
  const fallback: StoreData = {
    whatsappNumber: site.contact.whatsappNumber,
    phoneNumber: site.contact.phoneNumber,
    brands: site.brands,
    showcases: [],
    publicidad: null,
  };

  if (!pool) return fallback;

  try {
    await ensureSchemaColumns();
    const [telRows] = await pool.query<RowDataPacket[]>(
      'SELECT numero, whatsapp, activo FROM telefonos ORDER BY id ASC'
    );
    const waRow = telRows.find((t) => Boolean(t.whatsapp) && Boolean(t.activo));
    const telRow = telRows.find((t) => !t.whatsapp && Boolean(t.activo));

    const whatsappNumber = waRow?.numero ? String(waRow.numero) : fallback.whatsappNumber;
    const phoneNumber = telRow?.numero ? String(telRow.numero) : fallback.phoneNumber;

    const [prodRows] = await pool.query<RowDataPacket[]>(
      `SELECT p.id, p.marca_id, m.nombre AS marca_nombre, p.categoria,
              p.precio, p.precio_descuento,
              DATE_FORMAT(p.oferta_fin, '%Y-%m-%dT%H:%i:%sZ') AS oferta_fin,
              p.actualizado_en
       FROM productos p
       LEFT JOIN marcas m ON m.id = p.marca_id
       WHERE p.activo = TRUE AND (m.id IS NULL OR m.activo = TRUE)
       ORDER BY p.orden ASC, p.id ASC`
    );

    const [adRows] = await pool.query<RowDataPacket[]>(
      'SELECT id, titulo, enlace, actualizado_en FROM publicidad WHERE activo = TRUE ORDER BY id DESC LIMIT 1'
    );
    const ad = adRows[0];
    const adEnlace = ad?.enlace && /^(https?:\/\/|\/)/i.test(String(ad.enlace).trim())
      ? String(ad.enlace).trim()
      : null;
    const publicidad: StorePublicidad | null = ad
      ? {
          id: Number(ad.id),
          titulo: String(ad.titulo || 'Publicidad Línea Gas'),
          enlace: adEnlace,
          imgUrl: `/api/imagen?tipo=publicidad&id=${ad.id}&v=${ad.actualizado_en ? new Date(ad.actualizado_en).getTime() : Date.now()}`,
        }
      : null;

    // Si aún no hay productos en BD, usar fallback de site.ts
    if (prodRows.length === 0) {
      return { whatsappNumber, phoneNumber, brands: site.brands, showcases: [], publicidad };
    }

    const nowMs = Date.now();
    const mapped = prodRows.map((p) => {
      const ts = p.actualizado_en ? new Date(p.actualizado_en).getTime() : nowMs;
      const basePrice = Number(p.precio);
      const discPrice = p.precio_descuento !== null && p.precio_descuento !== '' ? Number(p.precio_descuento) : null;
      const offerEndsAt = p.oferta_fin ? String(p.oferta_fin) : null;
      const offerNotExpired = !offerEndsAt || new Date(offerEndsAt).getTime() > nowMs;
      const hasOffer = discPrice !== null && discPrice > 0 && discPrice < basePrice && offerNotExpired;
      const effectivePrice = hasOffer ? discPrice : basePrice;
      return {
        id: Number(p.id),
        marcaNombre: p.marca_nombre ? String(p.marca_nombre) : 'Genérico',
        categoria: String(p.categoria),
        price: effectivePrice,
        originalPrice: basePrice,
        hasOffer,
        offerEndsAt: hasOffer ? offerEndsAt : null,
        formattedPrice: formatSoles(effectivePrice),
        formattedOriginalPrice: hasOffer ? formatSoles(basePrice) : undefined,
        imgUrl: `/api/imagen?tipo=producto&id=${p.id}&v=${ts}`,
      };
    });

    // Construir vitrinas de Products.astro desde MySQL (1 botón por marca en 10 kg, igual que 45 kg)
    const p10All = mapped.filter((p) => p.categoria === 'balon_10kg_normal' || p.categoria === 'balon_10kg_premium');
    const p10ByBrand = new Map<string, (typeof mapped)[number]>();
    for (const p of p10All) {
      const existing = p10ByBrand.get(p.marcaNombre);
      if (!existing || (existing.categoria !== 'balon_10kg_normal' && p.categoria === 'balon_10kg_normal')) {
        p10ByBrand.set(p.marcaNombre, p);
      }
    }
    const p10 = Array.from(p10ByBrand.values());
    const p45 = mapped.filter((p) => p.categoria === 'balon_45kg');
    const pKit = mapped.filter((p) => p.categoria === 'kit');

    const showcases: StoreShowcase[] = [];
    if (p10.length > 0) {
      showcases.push({
        id: '10',
        title: 'Balones de 10 kg',
        imgClass: 'h-64 sm:h-72 md:h-80 lg:h-96 max-h-[380px] w-auto object-contain drop-shadow-lg select-none',
        frameClass: 'h-64 sm:h-72 md:h-80 lg:h-96 max-h-[380px]',
        brands: p10.map((p) => ({
          label: p.marcaNombre,
          name: `${p.marcaNombre} 10 kg`,
          price: p.formattedPrice,
          originalPrice: p.formattedOriginalPrice,
          hasOffer: p.hasOffer,
          offerEndsAt: p.offerEndsAt,
          img: p.imgUrl,
          alt: `Balón de gas 10 kg ${p.marcaNombre} a domicilio en Chiclayo`,
          msg: `Hola Línea Gas, deseo pedir un balón de 10 kg ${p.marcaNombre} a domicilio en Chiclayo.`,
        })),
      });
    }
    if (p45.length > 0) {
      showcases.push({
        id: '45',
        title: 'Cilindros de 45 kg',
        imgClass: 'h-64 sm:h-72 md:h-80 lg:h-96 max-h-[380px] w-auto object-contain drop-shadow-lg select-none',
        frameClass: 'h-64 sm:h-72 md:h-80 lg:h-96 max-h-[380px]',
        brands: p45.map((p) => ({
          label: p.marcaNombre,
          name: `${p.marcaNombre} 45 kg Industrial`,
          price: p.formattedPrice,
          originalPrice: p.formattedOriginalPrice,
          hasOffer: p.hasOffer,
          offerEndsAt: p.offerEndsAt,
          img: p.imgUrl,
          alt: `Cilindro de gas 45 kg ${p.marcaNombre} Industrial en Chiclayo`,
          msg: `Hola Línea Gas, deseo cotizar cilindros de 45 kg de ${p.marcaNombre} para mi negocio en Chiclayo.`,
        })),
      });
    }
    if (pKit.length > 0) {
      showcases.push({
        id: 'kit',
        title: 'Kits de Regulador y Válvula',
        imgClass: 'h-52 sm:h-60 md:h-68 lg:h-72 max-h-[300px] w-auto object-contain drop-shadow-md select-none',
        frameClass: 'h-52 sm:h-60 md:h-68 lg:h-72 max-h-[300px]',
        brands: pKit.map((p) => ({
          label: `Kit ${p.marcaNombre}`,
          name: `Kit Regulador ${p.marcaNombre}`,
          price: p.formattedPrice,
          originalPrice: p.formattedOriginalPrice,
          hasOffer: p.hasOffer,
          offerEndsAt: p.offerEndsAt,
          img: p.imgUrl,
          alt: `Kit de regulador y válvula de gas ${p.marcaNombre} en Chiclayo`,
          msg: `Hola Línea Gas, deseo pedir el Kit de Regulador y accesorios de ${p.marcaNombre} para Chiclayo.`,
        })),
      });
    }

    // Construir marcas del configurador Hero estrictamente desde los productos activos en MySQL
    const norm = (s: string) => s.toLowerCase().trim();
    const brandNames = Array.from(
      new Set(mapped.filter((p) => p.categoria !== 'kit').map((p) => p.marcaNombre))
    );

    const brands: GasBrand[] = brandNames.map((brandName) => {
      const base = site.brands.find((b) => norm(b.name) === norm(brandName));
      const m10 = mapped.find((p) => norm(p.marcaNombre) === norm(brandName) && p.categoria === 'balon_10kg_normal');
      const m10p = mapped.find((p) => norm(p.marcaNombre) === norm(brandName) && p.categoria === 'balon_10kg_premium');
      const m45 = mapped.find((p) => norm(p.marcaNombre) === norm(brandName) && p.categoria === 'balon_45kg');
      const idSlug = base?.id ?? norm(brandName).replace(/\s+/g, '-');

      return {
        id: idSlug,
        name: brandName,
        badge: base?.badge ?? 'Distribución oficial',
        description: base?.description ?? `Balones de gas ${brandName} a domicilio.`,
        image: m10?.imgUrl ?? m10p?.imgUrl ?? m45?.imgUrl ?? base?.image ?? '',
        has45kg: Boolean(m45),
        image45: m45?.imgUrl,
        products: {
          ...(m10 ? {
            regular: {
              ...(base?.products.regular ?? {
                id: `${idSlug}-10kg-regular`,
                capacity: '10 kg',
                tier: 'Regular' as const,
                valveType: 'Válvula estándar',
                description: 'Para uso doméstico diario.',
                badge: 'Uso diario',
                isPlaceholder: false,
              }),
              name: `${brandName} 10 kg Regular`,
              price: m10.price,
              originalPrice: m10.hasOffer ? m10.originalPrice : undefined,
              hasOffer: m10.hasOffer,
              offerEndsAt: m10.offerEndsAt,
              image: m10.imgUrl,
            },
          } : {}),
          ...(m10p ? {
            premium: {
              ...(base?.products.premium ?? {
                id: `${idSlug}-10kg-premium`,
                capacity: '10 kg',
                tier: 'Premium' as const,
                valveType: 'Válvula Premium',
                description: 'Máxima seguridad.',
                badge: 'Más seguro',
                isPlaceholder: false,
              }),
              name: `${brandName} 10 kg Premium`,
              price: m10p.price,
              originalPrice: m10p.hasOffer ? m10p.originalPrice : undefined,
              hasOffer: m10p.hasOffer,
              offerEndsAt: m10p.offerEndsAt,
              image: m10p.imgUrl,
            },
          } : {}),
          ...(m45 ? {
            industrial45: {
              ...(base?.products.industrial45 ?? {
                id: `${idSlug}-45kg`,
                capacity: '45 kg',
                tier: 'Industrial' as const,
                valveType: 'Válvula industrial',
                description: 'Para restaurantes y negocios.',
                badge: 'Negocios',
                isPlaceholder: false,
              }),
              name: `${brandName} 45 kg Industrial`,
              price: m45.price,
              originalPrice: m45.hasOffer ? m45.originalPrice : undefined,
              hasOffer: m45.hasOffer,
              offerEndsAt: m45.offerEndsAt,
              image: m45.imgUrl,
            },
          } : {}),
        } as GasBrand['products'],
      };
    });

    return { whatsappNumber, phoneNumber, brands, showcases, publicidad };
  } catch {
    return fallback;
  }
}
