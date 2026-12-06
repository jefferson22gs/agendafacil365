import { Navbar } from "@/components/landing/Navbar";
import { HeroSection } from "@/components/landing/HeroSection";
import { PartnersSection } from "@/components/landing/PartnersSection";
import { FeaturesSection } from "@/components/landing/FeaturesSection";
import { ProfilesSection } from "@/components/landing/ProfilesSection";
import { TestimonialsSection } from "@/components/landing/TestimonialsSection";
import { PricingSection } from "@/components/landing/PricingSection";
import { FAQSection } from "@/components/landing/FAQSection";
import { CTASection } from "@/components/landing/CTASection";
import { Footer } from "@/components/landing/Footer";
import { FloatingChat } from "@/components/landing/FloatingChat";
import { VideoSection } from "@/components/landing/VideoSection";
import { InnovationSection } from "@/components/landing/InnovationSection";
import { SegmentsSection } from "@/components/landing/SegmentsSection";
import { IS_DEMO } from "@/config/demo";
import { useEffect } from "react";
import { initPixel } from "@/lib/metaPixel";
import { ConsentBanner } from "@/components/ConsentBanner";

// TestimonialsSection agora é "Como funciona" (sem depoimentos).
const Index = () => {
  // Pixel só no site de vendas (não no painel nem nas páginas dos salões, onde estão os clientes deles).
  useEffect(() => { if (!IS_DEMO) initPixel(); }, []);
  return (
    <div className="min-h-screen overflow-x-hidden bg-background">
      {!IS_DEMO && <ConsentBanner />}
      <Navbar />
      <main>
        <HeroSection />
        {IS_DEMO ? null : <VideoSection />}
        <SegmentsSection />
        <PartnersSection />
        <InnovationSection />
        <FeaturesSection />
        <TestimonialsSection />
        <ProfilesSection />
        <PricingSection />
        <FAQSection />
        <CTASection />
      </main>
      <Footer />
      <FloatingChat />
    </div>
  );
};

export default Index;
