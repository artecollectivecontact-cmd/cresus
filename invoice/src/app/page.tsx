import { redirect } from "next/navigation";
// L'outil s'utilise via la boutique : arte-collective.com/apps/invoice
export default function Home() {
  redirect("https://arte-collective.com/apps/invoice");
}
