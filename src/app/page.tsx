import { PublicOffers } from "@/components/public-offers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Julius · Ofertas de hoje" };

export default function Home() {
  return <PublicOffers />;
}