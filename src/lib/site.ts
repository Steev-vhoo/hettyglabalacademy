export const site = {
  name: "Hetty Global Academy",
  shortName: "HGA",
  tagline: "Empowering Minds. Elevating Careers. Transforming Futures.",
  motto: "Learn · Grow · Excel",
  promise: "Your Knowledge. Your Confidence. Your Global Opportunity.",
  pillars: ["Nursing", "Language", "Education", "Mentorship"],
  description:
    "NCLEX-RN preparation, English for beginners and CELPIP coaching, and international career mentorship led by Registered Nurse Harriet K — for internationally trained nurses and professionals in Ghana, Africa, Canada and worldwide.",
  mission:
    "To empower aspiring and internationally trained professionals through accessible, high-quality education, personalized mentorship and transformative learning opportunities.",
  vision:
    "To become a globally recognized educational and mentorship institution, bridging knowledge, opportunity and professional development across borders.",
  url: (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, ""),
  // Contact details are fixed here on purpose, not read from Vercel environment variables: an old value left in
  // Vercel (e.g. NEXT_PUBLIC_CONTACT_EMAIL) would otherwise override them on every deploy. Change them here.
  email: "info@hettyglobalacademy.com",
  // WhatsApp: +1 (778) 682-6414, digits only for wa.me links.
  whatsapp: "17786826414",
  founder: { name: "Harriet K", title: "Registered Nurse · Founder & CEO" },
  social: {
    tiktokHandle: process.env.NEXT_PUBLIC_TIKTOK_HANDLE || "stylenurse1",
    // Academy (business) account, and Harriet's own account.
    instagram: "https://www.instagram.com/hettyglobalacademy/",
    instagramPersonal: "https://www.instagram.com/rn_hetty/",
    facebook: process.env.NEXT_PUBLIC_FACEBOOK_URL || "",
  },
};

export const tiktokProfileUrl = `https://www.tiktok.com/@${site.social.tiktokHandle}`;

/** "Follow us" links, in display order; accounts without a URL are left out. */
export const socialLinks = [
  { href: tiktokProfileUrl, label: "TikTok" },
  { href: site.social.instagram, label: "Instagram" },
  { href: site.social.instagramPersonal, label: "Harriet's Instagram" },
  { href: site.social.facebook, label: "Facebook" },
].filter((s) => s.href);

export function whatsappLink(text = "Hello Hetty Global Academy, I'd like to ask about your programs.") {
  if (!site.whatsapp) return "/contact";
  return `https://wa.me/${site.whatsapp}?text=${encodeURIComponent(text)}`;
}

export const nav = [
  { href: "/", label: "Home" },
  { href: "/about", label: "About" },
  { href: "/programs", label: "Programs" },
  { href: "/resources", label: "Resources" },
  { href: "/videos", label: "Videos" },
  { href: "/blog", label: "Blog" },
  { href: "/contact", label: "Contact" },
];
