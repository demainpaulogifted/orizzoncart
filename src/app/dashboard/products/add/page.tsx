
'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';
import { generateSlug } from '@/lib/utils';

type ProductImage = {
  url: string;
};

type Merchant = {
  id: string;
  merchant_type: string | null;
  is_active: boolean;
  is_verified: boolean;
  payment_receiving_status: string | null;
  is_on_marketplace: boolean;
  currency_code: string | null;
};

type AIDraft = {
  name?: string;
  description?: string;
  category?: string;
  suggested_price?: number | null;
  selling_points?: string[];
  keywords?: string[];
};

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

const IMAGE_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
};

/**
 * AI instructions are handled automatically.
 * Merchants no longer need to write prompts.
 */
const PRODUCT_AI_INSTRUCTION = `
You are OrizzonCart's professional AI e-commerce product listing assistant.

Analyze the uploaded product images and any existing product information.

Generate a professional, customer-friendly, SEO-optimized product listing suitable for Nigerian e-commerce customers.

Your objectives:
- Create a clear, searchable, attractive product name.
- Write a compelling and professional product description.
- Suggest the most appropriate product category.
- Identify relevant selling points.
- Generate useful search keywords.
- Suggest a selling price ONLY when reasonably supported by the available information.

Rules:
- Use uploaded product images as your primary source of information.
- Use existing merchant-provided product details where available.
- Use the existing category list to select an appropriate category when possible.
- Do not invent brands, materials, dimensions, specifications, warranties, certifications, or product capabilities.
- Do not make misleading claims.
- Do not invent a price when there is insufficient information.
- If a merchant has already entered a price, do not override it.
- If information is uncertain, leave it out rather than guessing.
- Make descriptions persuasive, natural, readable and customer-focused.
- Avoid keyword stuffing.
- Keep the product name concise and professional.

Return the product listing in the structured format expected by the product-agent API.
`.trim();

function getFileExtension(file: File): string | null {
  const extension = file.name.split('.').pop()?.toLowerCase();

  if (extension && IMAGE_TYPES[extension]) {
    return extension;
  }

  const mimeExtension = Object.entries(IMAGE_TYPES).find(
    ([, mimeType]) => mimeType === file.type
  )?.[0];

  return mimeExtension === 'jpeg' ? 'jpg' : mimeExtension || null;
}

export default function AddProductPage() {
  const router = useRouter();

  const [supabase] = useState(() => createClient());

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    name: '',
    price: '',
    description: '',
    category: '',
    is_digital: false,
    stock: 0,
    track_inventory: true,
    allow_backorders: false,
    show_in_storefront: true,
    show_in_marketplace: true,
    is_flash_deal: false,
    flash_deal_price: '',
    flash_deal_days: '7',
  });

  const [images, setImages] = useState<ProductImage[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [existingCategories, setExistingCategories] = useState<string[]>([]);
  const [merchantType, setMerchantType] = useState<string | null>(null);
  const [marketplaceEligible, setMarketplaceEligible] = useState(false);
  const [currencyCode, setCurrencyCode] = useState('NGN');

  // AI Product Agent
  // Manual prompt state removed. AI instructions are automatic.
  const [aiLoading, setAiLoading] = useState(false);
  const [aiDraft, setAiDraft] = useState<AIDraft | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError) throw authError;
        if (!user) return;

        const activeMerchantId = document.cookie
          .split('; ')
          .find((row) => row.startsWith('active_merchant_id='))
          ?.split('=')[1];

        const { data: merchants, error: merchantError } = await supabase
          .from('merchants')
          .select(
            'id, merchant_type, is_active, is_verified, payment_receiving_status, is_on_marketplace, currency_code'
          )
          .eq('user_id', user.id);

        if (merchantError) throw merchantError;

        const merchantList = (merchants || []) as Merchant[];

        const merchant =
          merchantList.find((item) => item.id === activeMerchantId) ||
          merchantList[0];

        if (!cancelled && merchant) {
          setCurrencyCode(merchant.currency_code || 'NGN');
          setMerchantType(merchant.merchant_type || 'physical');

          setMarketplaceEligible(
            merchant.is_active === true &&
              merchant.is_verified === true &&
              merchant.payment_receiving_status === 'ACTIVE' &&
              merchant.is_on_marketplace === true
          );
        }

        const { data: products, error: productsError } = await supabase
          .from('products')
          .select('category')
          .not('category', 'is', null);

        if (productsError) {
          console.error('Failed to load product categories:', productsError);
        }

        if (!cancelled && products) {
          const categories = [
            ...new Set(
              products
                .map(
                  (product: { category: string | null }) => product.category
                )
                .filter((category): category is string => Boolean(category))
            ),
          ];

          setExistingCategories(categories);
        }
      } catch (error) {
        console.error('Failed to load product form:', error);
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [supabase]);

  // ==========================================
  // AI PRODUCT LISTING AGENT
  // ==========================================

  const handleProductAI = async () => {
    if (aiLoading || uploading) return;

    const hasProductInformation =
      images.length > 0 ||
      form.name.trim() !== '' ||
      form.description.trim() !== '' ||
      form.category.trim() !== '';

    if (!hasProductInformation) {
      toast.error(
        'Upload a product photo or enter some product information first.'
      );
      return;
    }

    setAiLoading(true);
    setAiDraft(null);

    try {
      const {
        data: { session },
        error: authError,
      } = await supabase.auth.getSession();

      if (authError) throw authError;

      if (!session?.access_token) {
        throw new Error('Your session has expired. Please sign in again.');
      }

      const response = await fetch('/api/product-agent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          // Automatically generated instructions.
          instruction: PRODUCT_AI_INSTRUCTION,

          // Automatically include all uploaded product photos.
          images: images.map((image) => image.url),

          // Include any information already entered by the merchant.
          current: {
            name: form.name.trim(),
            description: form.description.trim(),
            category: form.category.trim(),
            price: form.price,
            currency: currencyCode,
          },

          // Help AI choose from existing product categories.
          categories: existingCategories,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || 'The AI could not generate your listing.'
        );
      }

      setAiDraft(data.product);

      toast.success('AI product draft generated successfully!');
    } catch (error) {
      console.error('Product AI error:', error);

      toast.error(
        error instanceof Error
          ? error.message
          : 'AI product generation failed.'
      );
    } finally {
      setAiLoading(false);
    }
  };

  const applyAIDraft = () => {
    if (!aiDraft) return;

    setForm((previous) => ({
      ...previous,
      name: aiDraft.name || previous.name,
      description: aiDraft.description || previous.description,
      category: aiDraft.category || previous.category,

      // Only suggest a price if the merchant has not entered one.
      price:
        aiDraft.suggested_price != null &&
        previous.price.trim() === ''
          ? String(aiDraft.suggested_price)
          : previous.price,
    }));

    toast.success(
      'AI draft applied! Review your product before publishing.'
    );
  };

  // ==========================================
  // IMAGE UPLOAD
  // ==========================================

  const handleImageUpload = async (
    selectedFiles: FileList | null
  ) => {
    if (!selectedFiles || selectedFiles.length === 0) {
      toast.error('No photo was selected. Please try again.');
      return;
    }

    if (uploading) return;

    setUploading(true);

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) {
        throw new Error(
          `Could not verify your login: ${authError.message}`
        );
      }

      if (!user) {
        throw new Error(
          'Your session has expired. Sign in and try again.'
        );
      }

      const uploadedImages: ProductImage[] = [];
      const failures: string[] = [];

      for (const file of Array.from(selectedFiles)) {
        if (file.size === 0) {
          failures.push(`${file.name}: The selected file is empty.`);
          continue;
        }

        if (file.size > MAX_IMAGE_SIZE) {
          failures.push(
            `${file.name}: The image must be 5 MB or smaller.`
          );
          continue;
        }

        const extension = getFileExtension(file);

        if (!extension) {
          failures.push(
            `${file.name}: Unsupported format. Choose JPG, PNG, WebP, GIF or AVIF.`
          );
          continue;
        }

        const contentType = IMAGE_TYPES[extension];
        const filePath = `${user.id}/${crypto.randomUUID()}.${extension}`;

        const { data: uploadData, error: uploadError } =
          await supabase.storage
            .from('product-images')
            .upload(filePath, file, {
              contentType,
              cacheControl: '3600',
              upsert: false,
            });

        if (uploadError) {
          console.error(
            'Supabase image upload failed:',
            uploadError
          );
          failures.push(`${file.name}: ${uploadError.message}`);
          continue;
        }

        const uploadedPath = uploadData?.path;

        if (!uploadedPath) {
          failures.push(
            `${file.name}: Supabase uploaded no file path.`
          );
          continue;
        }

        const { data: publicUrlData } = supabase.storage
          .from('product-images')
          .getPublicUrl(uploadedPath);

        if (!publicUrlData?.publicUrl) {
          failures.push(
            `${file.name}: Could not create the image URL.`
          );
          continue;
        }

        uploadedImages.push({
          url: publicUrlData.publicUrl,
        });
      }

      if (uploadedImages.length > 0) {
        setImages((previous) => [
          ...previous,
          ...uploadedImages,
        ]);

        // New images require a fresh AI analysis.
        setAiDraft(null);

        toast.success(
          `${uploadedImages.length} photo${
            uploadedImages.length === 1 ? '' : 's'
          } uploaded successfully.`
        );
      }

      if (failures.length > 0) {
        console.error('Image upload failures:', failures);

        toast.error(failures.slice(0, 2).join(' '), {
          duration: 8000,
        });

        if (failures.length > 2) {
          toast.error(
            `${failures.length - 2} more image(s) could not be uploaded.`
          );
        }
      }

      if (uploadedImages.length === 0 && failures.length === 0) {
        toast.error(
          'No images were uploaded. Select a photo and try again.'
        );
      }
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : 'An unexpected error occurred.';

      console.error('Image upload error:', error);

      toast.error(`Image upload failed: ${message}`, {
        duration: 8000,
      });
    } finally {
      setUploading(false);

      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const removeImage = (index: number) => {
    setImages((previous) =>
      previous.filter((_, imageIndex) => imageIndex !== index)
    );

    setAiDraft(null);
  };

  // ==========================================
  // PUBLISH PRODUCT
  // ==========================================

  const handleSubmit = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (saving || uploading || aiLoading) return;

    const productName = form.name.trim();
    const price = Number(form.price);

    if (!productName) {
      toast.error('Please enter a product name.');
      return;
    }

    if (
      form.price.trim() === '' ||
      !Number.isFinite(price) ||
      price < 0
    ) {
      toast.error('Please enter a valid product price.');
      return;
    }

    let flashDealPrice: number | null = null;
    let flashDealEndsAt: string | null = null;

    if (form.is_flash_deal) {
      flashDealPrice = Number(form.flash_deal_price);

      if (
        form.flash_deal_price.trim() === '' ||
        !Number.isFinite(flashDealPrice) ||
        flashDealPrice < 0
      ) {
        toast.error('Please enter a valid Flash Deal price.');
        return;
      }

      if (flashDealPrice >= price) {
        toast.error(
          'Flash Deal price must be lower than the normal price.'
        );
        return;
      }

      const days = parseInt(form.flash_deal_days, 10) || 7;
      const ends = new Date();

      ends.setDate(ends.getDate() + days);
      ends.setHours(23, 59, 59, 999);

      flashDealEndsAt = ends.toISOString();
    }

    setSaving(true);

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;

      if (!user) {
        throw new Error(
          'You must be signed in to publish a product.'
        );
      }

      const activeMerchantId = document.cookie
        .split('; ')
        .find((row) => row.startsWith('active_merchant_id='))
        ?.split('=')[1];

      const { data: merchants, error: merchantError } =
        await supabase
          .from('merchants')
          .select(
            'id, merchant_type, is_active, is_verified, payment_receiving_status, is_on_marketplace, currency_code'
          )
          .eq('user_id', user.id);

      if (merchantError) throw merchantError;

      const merchantList = (merchants || []) as Merchant[];

      const merchant =
        merchantList.find(
          (item) => item.id === activeMerchantId
        ) || merchantList[0];

      if (!merchant) {
        throw new Error(
          'No store found. Please create a store first.'
        );
      }

      const canPublishToMarketplace =
        merchant.is_active === true &&
        merchant.is_verified === true &&
        merchant.payment_receiving_status === 'ACTIVE' &&
        merchant.is_on_marketplace === true;

      const isDigital =
        merchant.merchant_type === 'digital'
          ? form.is_digital
          : false;

      const productData = {
        name: productName,
        price,
        currency_code: merchant.currency_code || currencyCode,
        description: form.description.trim(),
        category: form.category.trim() || null,
        images,
        slug: generateSlug(productName),
        is_digital: isDigital,
        is_active: true,
        show_in_storefront: form.show_in_storefront,
        show_in_marketplace:
          form.show_in_marketplace &&
          canPublishToMarketplace,
        merchant_id: merchant.id,
        stock: form.track_inventory
          ? Math.max(
              0,
              parseInt(form.stock.toString(), 10) || 0
            )
          : 999999,
        track_inventory: form.track_inventory,
        allow_backorders: form.allow_backorders,
        is_flash_deal: form.is_flash_deal,
        flash_deal_price: form.is_flash_deal
          ? flashDealPrice
          : null,
        flash_deal_ends_at: form.is_flash_deal
          ? flashDealEndsAt
          : null,
      };

      const { error: insertError } = await supabase
        .from('products')
        .insert(productData);

      if (insertError) throw insertError;

      toast.success(
        form.is_flash_deal
          ? 'Product created and added to Flash Deals!'
          : 'Product created successfully!'
      );

      router.push('/dashboard/products');
      router.refresh();
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : 'An unexpected error occurred.';

      console.error('Product creation failed:', error);

      toast.error(`Failed to create product: ${message}`);
    } finally {
      setSaving(false);
    }
  };

  const showDigitalOption = merchantType === 'digital';

  const hasAIInput =
    images.length > 0 ||
    form.name.trim() !== '' ||
    form.description.trim() !== '' ||
    form.category.trim() !== '';

  return (
    <div className="mx-auto max-w-4xl p-3 sm:p-6">
      <h1 className="mb-5 text-2xl font-bold text-gray-900">
        Add New Product
      </h1>

      <form onSubmit={handleSubmit} className="space-y-5">

        {/* ================================== */}
        {/* PRODUCT IMAGES */}
        {/* ================================== */}

        <div>
          <label className="mb-2 block text-sm font-medium text-gray-700">
            Product Images {images.length > 0 && `(${images.length})`}
          </label>

          {images.length > 0 && (
            <div className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
              {images.map((img, index) => (
                <div
                  key={img.url}
                  className="relative aspect-square overflow-hidden rounded-xl border bg-gray-100"
                >
                  <img
                    src={img.url}
                    alt={`Product ${index + 1}`}
                    className="absolute inset-0 h-full w-full object-cover"
                    loading="eager"
                    onError={(event) => {
                      console.error(
                        'Product image failed:',
                        img.url
                      );

                      event.currentTarget.style.display = 'none';

                      const fallback =
                        event.currentTarget.parentElement?.querySelector(
                          '[data-image-error]'
                        );

                      if (fallback instanceof HTMLElement) {
                        fallback.style.display = 'flex';
                      }
                    }}
                  />

                  <div
                    data-image-error
                    style={{ display: 'none' }}
                    className="absolute inset-0 items-center justify-center p-2 text-center text-xs text-red-600"
                  >
                    Image unavailable. Check Supabase Storage access.
                  </div>

                  <button
                    type="button"
                    onClick={() => removeImage(index)}
                    aria-label={`Remove product image ${index + 1}`}
                    className="absolute right-1 top-1 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-red-500 text-white"
                  >
                    ×
                  </button>

                  {index === 0 && (
                    <span className="absolute bottom-1 left-1 z-10 rounded bg-purple-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      Main
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          <input
            ref={fileInputRef}
            id="product-image-upload"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/avif,.jpg,.jpeg,.png,.webp,.gif,.avif"
            multiple
            className="sr-only"
            disabled={uploading}
            onChange={(event) => {
              const selectedFiles = event.currentTarget.files;

              if (selectedFiles && selectedFiles.length > 0) {
                void handleImageUpload(selectedFiles);
              } else {
                toast.error(
                  'No photo was selected. Please try again.'
                );
              }
            }}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="flex h-32 w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-purple-300 bg-gray-50 transition-colors hover:border-purple-500 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span className="text-2xl">📷</span>

            <span className="mt-1.5 text-sm font-bold text-gray-700">
              {uploading
                ? 'Uploading...'
                : images.length === 0
                  ? 'Tap to add photos'
                  : 'Add more photos'}
            </span>

            <span className="mt-1 text-xs text-gray-500">
              Select one or more photos from your phone
            </span>
          </button>

          <p className="mt-1.5 text-xs text-gray-500">
            JPG, PNG, WebP, GIF and AVIF. Maximum 5 MB per image.
          </p>
        </div>

        {/* ================================== */}
        {/* COMPACT AUTOMATIC AI PRODUCT AGENT */}
        {/* ================================== */}

        <section className="overflow-hidden rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white shadow-sm">
          <div className="p-3 sm:p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-xl text-white">
                ✨
              </div>

              <div className="min-w-0 flex-1">
                <h2 className="text-base font-bold leading-tight text-gray-900 sm:text-lg">
                  AI Product Listing Agent
                </h2>

                <p className="mt-0.5 text-xs leading-snug text-gray-600">
                  Generate a professional, SEO-ready listing automatically.
                </p>
              </div>
            </div>

            {/* No prompt field. AI instructions are automatic. */}

            <button
              type="button"
              onClick={() => void handleProductAI()}
              disabled={
                aiLoading ||
                uploading ||
                !hasAIInput
              }
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-3 py-3 text-sm font-bold text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50 sm:text-base"
            >
              {aiLoading ? (
                <>
                  <span className="animate-pulse">⏳</span>
                  Analyzing product...
                </>
              ) : (
                <>✨ Generate Product Listing</>
              )}
            </button>

            <p className="mt-1.5 text-[11px] leading-snug text-gray-500">
              AI automatically uses your photos, details and product
              categories. Review the draft before applying.
            </p>
          </div>

          {/* AI RESULTS */}

          {aiDraft && (
            <div className="border-t border-violet-200 bg-white p-3 sm:p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-gray-900">
                  Your AI-generated draft
                </h3>

                <span className="shrink-0 rounded-full bg-violet-100 px-2 py-1 text-xs font-semibold text-violet-700">
                  Draft
                </span>
              </div>

              {aiDraft.name && (
                <div className="mb-3">
                  <label className="mb-1 block text-xs font-bold uppercase text-gray-500">
                    Product Name
                  </label>

                  <p className="rounded-lg bg-gray-50 p-3 text-sm font-semibold text-gray-900">
                    {aiDraft.name}
                  </p>
                </div>
              )}

              {aiDraft.category && (
                <div className="mb-3">
                  <label className="mb-1 block text-xs font-bold uppercase text-gray-500">
                    Suggested Category
                  </label>

                  <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-900">
                    {aiDraft.category}
                  </p>
                </div>
              )}

              {aiDraft.description && (
                <div className="mb-3">
                  <label className="mb-1 block text-xs font-bold uppercase text-gray-500">
                    Product Description
                  </label>

                  <p className="whitespace-pre-wrap rounded-lg bg-gray-50 p-3 text-sm leading-relaxed text-gray-800">
                    {aiDraft.description}
                  </p>
                </div>
              )}

              {aiDraft.suggested_price != null && (
                <div className="mb-3">
                  <label className="mb-1 block text-xs font-bold uppercase text-gray-500">
                    Suggested Price
                  </label>

                  <p className="rounded-lg bg-gray-50 p-3 font-bold text-gray-900">
                    {currencyCode}{' '}
                    {aiDraft.suggested_price.toLocaleString()}
                  </p>

                  <p className="mt-1 text-xs text-gray-500">
                    Suggested only. You decide the final selling price.
                  </p>
                </div>
              )}

              {aiDraft.selling_points &&
                aiDraft.selling_points.length > 0 && (
                  <div className="mb-3">
                    <label className="mb-1 block text-xs font-bold uppercase text-gray-500">
                      Selling Points
                    </label>

                    <ul className="space-y-1 rounded-lg bg-gray-50 p-3 text-sm text-gray-800">
                      {aiDraft.selling_points.map((point, index) => (
                        <li key={index}>• {point}</li>
                      ))}
                    </ul>
                  </div>
                )}

              {aiDraft.keywords &&
                aiDraft.keywords.length > 0 && (
                  <div className="mb-3">
                    <label className="mb-1 block text-xs font-bold uppercase text-gray-500">
                      Search Keywords
                    </label>

                    <div className="flex flex-wrap gap-1.5">
                      {aiDraft.keywords.map((keyword, index) => (
                        <span
                          key={index}
                          className="rounded-full bg-violet-100 px-2.5 py-1 text-xs text-violet-800"
                        >
                          {keyword}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

              <button
                type="button"
                onClick={applyAIDraft}
                className="w-full rounded-xl bg-gray-900 px-4 py-3 text-sm font-bold text-white hover:bg-gray-800"
              >
                Apply AI Draft to Product Form
              </button>

              <button
                type="button"
                onClick={() => {
                  setAiDraft(null);
                  void handleProductAI();
                }}
                disabled={aiLoading}
                className="mt-2 w-full rounded-xl border border-violet-200 px-4 py-2.5 text-sm font-semibold text-violet-700 hover:bg-violet-50 disabled:opacity-50"
              >
                Regenerate Draft
              </button>
            </div>
          )}
        </section>

        {/* ================================== */}
        {/* CATEGORY */}
        {/* ================================== */}

        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">
            Category (Optional)
          </label>

          <input
            list="categories"
            value={form.category}
            onChange={(event) =>
              setForm({ ...form, category: event.target.value })
            }
            placeholder="e.g., Men clothes, Summer Sale..."
            className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:ring-2 focus:ring-purple-500"
          />

          <datalist id="categories">
            {existingCategories.map((category) => (
              <option key={category} value={category} />
            ))}
          </datalist>
        </div>

        {/* PRODUCT NAME */}

        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">
            Product Name *
          </label>

          <input
            required
            value={form.name}
            onChange={(event) =>
              setForm({ ...form, name: event.target.value })
            }
            className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:ring-2 focus:ring-purple-500"
          />
        </div>

        {/* NORMAL PRICE */}

        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">
            Normal Price ({currencyCode}) *
          </label>

          <input
            required
            type="number"
            min="0"
            step="any"
            value={form.price}
            onChange={(event) =>
              setForm({ ...form, price: event.target.value })
            }
            className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:ring-2 focus:ring-purple-500"
          />

          <p className="mt-1 text-xs text-gray-500">
            This is the price shown everywhere except Flash Deals.
          </p>
        </div>

        {/* VISIBILITY */}

        <div className="space-y-4 rounded-2xl border border-purple-200 bg-purple-50 p-4 sm:p-5">
          <div>
            <h3 className="font-bold text-gray-900">
              Where should this product appear?
            </h3>

            <p className="mt-1 text-xs text-gray-600">
              Choose where customers can discover this product.
            </p>
          </div>

          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              checked={form.show_in_storefront}
              onChange={(event) =>
                setForm({
                  ...form,
                  show_in_storefront: event.target.checked,
                })
              }
              className="mt-1 h-5 w-5 rounded text-purple-600"
            />

            <span>
              <span className="block text-sm font-semibold text-gray-900">
                Show in my Storefront
              </span>

              <span className="block text-xs text-gray-500">
                Customers can find it in your own online store.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              checked={
                marketplaceEligible &&
                form.show_in_marketplace
              }
              disabled={!marketplaceEligible}
              onChange={(event) =>
                setForm({
                  ...form,
                  show_in_marketplace: event.target.checked,
                })
              }
              className="mt-1 h-5 w-5 rounded text-purple-600 disabled:opacity-40"
            />

            <span>
              <span className="block text-sm font-semibold text-gray-900">
                Show in OrizzonCart Marketplace
              </span>

              <span className="block text-xs text-gray-500">
                {marketplaceEligible
                  ? 'Customers can discover it across the marketplace.'
                  : 'Unavailable until your store is active, verified, and approved for the marketplace.'}
              </span>
            </span>
          </label>
        </div>

        {/* FLASH DEAL */}

        <div className="rounded-2xl border-2 border-orange-200 bg-orange-50 p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-3">
            <input
              type="checkbox"
              id="is_flash_deal"
              checked={form.is_flash_deal}
              onChange={(event) =>
                setForm({
                  ...form,
                  is_flash_deal: event.target.checked,
                })
              }
              className="h-5 w-5 rounded text-orange-600"
            />

            <label
              htmlFor="is_flash_deal"
              className="font-bold text-gray-900"
            >
              ⚡ Add to Flash Deals
            </label>
          </div>

          {form.is_flash_deal && (
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">
                  Flash Deal Price ({currencyCode}) *
                </label>

                <input
                  type="number"
                  min="0"
                  step="any"
                  value={form.flash_deal_price}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      flash_deal_price: event.target.value,
                    })
                  }
                  placeholder="Must be lower than normal price"
                  className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:ring-2 focus:ring-orange-500"
                />

                <p className="mt-1 text-xs text-gray-500">
                  Only shown inside the Flash Deals section.
                </p>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">
                  Deal Duration
                </label>

                <select
                  value={form.flash_deal_days}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      flash_deal_days: event.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="7">7 days</option>
                  <option value="14">14 days</option>
                  <option value="30">30 days</option>
                </select>
              </div>
            </div>
          )}
        </div>

        {/* DESCRIPTION */}

        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">
            Description
          </label>

          <textarea
            rows={5}
            value={form.description}
            onChange={(event) =>
              setForm({ ...form, description: event.target.value })
            }
            className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:ring-2 focus:ring-purple-500"
          />
        </div>

        {/* INVENTORY */}

        <div className="border-t pt-6">
          <h3 className="mb-4 text-lg font-bold text-gray-900">
            Inventory Management
          </h3>

          <div className="mb-4 flex items-center gap-3">
            <input
              type="checkbox"
              id="trackInventory"
              checked={form.track_inventory}
              onChange={(event) =>
                setForm({
                  ...form,
                  track_inventory: event.target.checked,
                })
              }
              className="h-5 w-5 rounded text-purple-600"
            />

            <label
              htmlFor="trackInventory"
              className="font-medium text-gray-700"
            >
              Track inventory for this product
            </label>
          </div>

          {form.track_inventory && (
            <>
              <div className="mb-4">
                <label className="mb-1 block text-sm font-medium text-gray-700">
                  Stock Quantity
                </label>

                <input
                  type="number"
                  min="0"
                  value={form.stock}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      stock: parseInt(event.target.value, 10) || 0,
                    })
                  }
                  className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:ring-2 focus:ring-purple-500"
                  placeholder="How many units available?"
                />
              </div>

              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  id="allowBackorders"
                  checked={form.allow_backorders}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      allow_backorders: event.target.checked,
                    })
                  }
                  className="h-5 w-5 rounded text-purple-600"
                />

                <label
                  htmlFor="allowBackorders"
                  className="font-medium text-gray-700"
                >
                  Allow customers to order when out of stock (backorders)
                </label>
              </div>
            </>
          )}
        </div>

        {/* DIGITAL PRODUCT */}

        {showDigitalOption && (
          <div className="flex items-center gap-3">
            <input
              type="checkbox"
              id="is_digital"
              checked={form.is_digital}
              onChange={(event) =>
                setForm({
                  ...form,
                  is_digital: event.target.checked,
                })
              }
              className="h-5 w-5 rounded text-purple-600"
            />

            <label
              htmlFor="is_digital"
              className="font-medium text-gray-700"
            >
              This is a digital product (download)
            </label>
          </div>
        )}

        {/* PUBLISH */}

        <button
          type="submit"
          disabled={saving || uploading || aiLoading}
          className="w-full rounded-xl bg-purple-600 py-3 font-bold text-white hover:bg-purple-700 disabled:opacity-50"
        >
          {saving ? 'Publishing...' : 'Publish Product 🚀'}
        </button>
      </form>
    </div>
  );
}
