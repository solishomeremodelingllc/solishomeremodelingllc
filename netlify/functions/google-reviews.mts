// Returns the business's Google rating and latest reviews (Places API (New)).
// Needs GOOGLE_PLACES_API_KEY. GOOGLE_PLACE_ID is optional: when it is not set,
// the place is looked up by name with a text search.

const BUSINESS_QUERY = "Solis Home Remodeling LLC, Chester County, PA";
const NAME_MUST_INCLUDE = "solis";
const FIELDS = ["id", "displayName", "rating", "userRatingCount", "reviews"];

type Review = {
  rating?: number;
  relativePublishTimeDescription?: string;
  publishTime?: string;
  text?: { text?: string };
  originalText?: { text?: string };
  authorAttribution?: { displayName?: string; uri?: string; photoUri?: string };
};

type Place = {
  id?: string;
  displayName?: { text?: string };
  rating?: number;
  userRatingCount?: number;
  reviews?: Review[];
};

const json = (body: unknown, cacheSeconds: number) =>
  new Response(JSON.stringify(body), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=0, must-revalidate",
      // Cache at Netlify's CDN so Google is only called a few times a day.
      "Netlify-CDN-Cache-Control": `public, durable, s-maxage=${cacheSeconds}, stale-while-revalidate=86400`,
    },
  });

async function findPlace(apiKey: string): Promise<Place | null> {
  const placeId = Netlify.env.get("GOOGLE_PLACE_ID");
  const headers = { "X-Goog-Api-Key": apiKey, "Content-Type": "application/json" };

  if (placeId) {
    const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
      headers: { ...headers, "X-Goog-FieldMask": FIELDS.join(",") },
    });
    if (!res.ok) throw new Error(`Place Details failed with ${res.status}`);
    return (await res.json()) as Place;
  }

  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: { ...headers, "X-Goog-FieldMask": FIELDS.map((f) => `places.${f}`).join(",") },
    body: JSON.stringify({ textQuery: BUSINESS_QUERY, pageSize: 5 }),
  });
  if (!res.ok) throw new Error(`Text Search failed with ${res.status}`);
  const data = (await res.json()) as { places?: Place[] };
  // Only accept a match whose name is clearly this business, so another company's reviews never show.
  return (data.places ?? []).find((p) => (p.displayName?.text ?? "").toLowerCase().includes(NAME_MUST_INCLUDE)) ?? null;
}

export default async () => {
  const apiKey = Netlify.env.get("GOOGLE_PLACES_API_KEY");
  if (!apiKey) return json({ configured: false }, 300);

  try {
    const place = await findPlace(apiKey);
    if (!place?.id) return json({ configured: true, found: false }, 3600);

    const id = encodeURIComponent(place.id);
    return json(
      {
        configured: true,
        found: true,
        name: place.displayName?.text ?? "",
        rating: place.rating ?? null,
        reviewCount: place.userRatingCount ?? 0,
        reviewsUrl: `https://search.google.com/local/reviews?placeid=${id}`,
        writeReviewUrl: `https://search.google.com/local/writereview?placeid=${id}`,
        reviews: (place.reviews ?? [])
          .map((r) => ({
            rating: r.rating ?? null,
            when: r.relativePublishTimeDescription ?? "",
            text: r.text?.text ?? r.originalText?.text ?? "",
            author: r.authorAttribution?.displayName ?? "Google user",
            authorUrl: r.authorAttribution?.uri ?? "",
            authorPhoto: r.authorAttribution?.photoUri ?? "",
          })),
      },
      43200,
    );
  } catch (error) {
    console.error("google-reviews:", error);
    return json({ configured: true, found: false, error: true }, 600);
  }
};

export const config = { path: "/api/google-reviews" };
