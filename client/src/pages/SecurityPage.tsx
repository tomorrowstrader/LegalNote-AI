import { motion } from "framer-motion";
import "@/styles/glass-pill.css";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import Logo from "@/components/Logo";
import { EarlyAccessForm } from "@/components/EarlyAccessForm";
import { LeadMagnetForm } from "@/components/LeadMagnetForm";
import { SecondaryPageHeader } from "@/components/SecondaryPageHeader";
import { 
  Shield, 
  Lock, 
  Server, 
  Eye, 
  FileCheck, 
  Users, 
  Database, 
  Key,
  CheckCircle,
  Mail,
  ArrowLeft,
  Clock,
  Trash2
} from "lucide-react";
import { useEffect, useState, useRef } from "react";

export default function SecurityPage() {
  useEffect(() => {
    document.title = "Security - LegalNote | Enterprise-Grade Data Protection for UK Solicitors";
    
    const metaDescription = document.querySelector('meta[name="description"]');
    if (metaDescription) {
      metaDescription.setAttribute('content', 'LegalNote keeps your client data safe with world-class security and data privacy measures. UK/EU data residency, GDPR compliance, encryption, and comprehensive audit trails.');
    }
    
    const setOrCreateMeta = (property: string, content: string) => {
      let meta = document.querySelector(`meta[property="${property}"]`);
      if (!meta) {
        meta = document.createElement('meta');
        meta.setAttribute('property', property);
        document.head.appendChild(meta);
      }
      meta.setAttribute('content', content);
    };
    
    setOrCreateMeta('og:title', 'Security - LegalNote | Enterprise-Grade Data Protection');
    setOrCreateMeta('og:description', 'World-class security for UK/EU legal practice. UK/EU data residency, GDPR compliance, encryption, and comprehensive audit trails.');
    setOrCreateMeta('og:type', 'website');
    setOrCreateMeta('og:url', window.location.href);
    setOrCreateMeta('og:site_name', 'LegalNote');
    setOrCreateMeta('og:image', 'https://legalnote.ai/og-security.png');
  }, []);

  const securityFeatures = [
    {
      icon: Lock,
      title: "End-to-End Encryption",
      description: "All data is encrypted in transit using TLS 1.3 and at rest using AES-256 encryption. Your client communications remain confidential at every stage."
    },
    {
      icon: Server,
      title: "UK/EU Data Residency",
      description: "Processing and infrastructure entirely within UK/EU borders. No data crosses international boundaries. Full alignment with UK/EU data protection law from capture to deletion."
    },
    {
      icon: Eye,
      title: "No AI Model Training",
      description: "We contractually guarantee that your data is never used to train AI models. Your confidential client information remains exactly that: confidential."
    },
    {
      icon: FileCheck,
      title: "Comprehensive Audit Trail",
      description: "Every action is logged with cryptographic signatures using HMAC-SHA256, creating tamper-evident records that stand up to regulatory scrutiny."
    },
    {
      icon: Users,
      title: "Role-Based Access Control",
      description: "Granular permissions ensure team members only access what they need. Admin controls, user management, and activity monitoring come as standard."
    },
    {
      icon: Database,
      title: "Automated Data Lifecycle",
      description: "GDPR-compliant data retention with configurable policies. Audio files auto-delete after your specified retention period while maintaining documentation."
    }
  ];

  const complianceStandards = [
    {
      name: "GDPR",
      description: "Full compliance with EU/UK General Data Protection Regulation",
      details: "https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/"
    },
    {
      name: "SRA Aligned",
      description: "Designed to support Solicitors Regulation Authority requirements",
      details: "https://www.sra.org.uk/solicitors/standards-regulations/"
    },
    {
      name: "ICO Registered",
      description: "Registered with the Information Commissioner's Office",
      details: "https://ico.org.uk/"
    }
  ];

  const [showEarlyAccessForm, setShowEarlyAccessForm] = useState(false);
  const [showLeadMagnetForm, setShowLeadMagnetForm] = useState(false);
  const [showFloatingCTA, setShowFloatingCTA] = useState(false);
  
  const enterpriseProtectionRef = useRef<HTMLElement>(null);
  const questionsRef = useRef<HTMLElement>(null);

  const handleRequestAccess = () => {
    setShowEarlyAccessForm(true);
  };

  useEffect(() => {
    const handleScroll = () => {
      if (enterpriseProtectionRef.current && questionsRef.current) {
        const y = window.scrollY + window.innerHeight / 2;
        const enterpriseTop = enterpriseProtectionRef.current.offsetTop;
        const questionsTop = questionsRef.current.offsetTop - 100;
        setShowFloatingCTA(y >= enterpriseTop && y < questionsTop);
      }
    };

    window.addEventListener('scroll', handleScroll);
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <div className="min-h-screen bg-[hsl(30,25%,97%)] dark:bg-background">
      <SecondaryPageHeader />

      <section className="relative py-20 overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-[hsl(30,30%,95%)] via-white to-[hsl(18,30%,95%)] dark:from-background dark:via-background dark:to-background" />
        <div className="relative max-w-7xl mx-auto px-6">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="text-center max-w-3xl mx-auto"
          >
            <div 
              className="ln-gloss ln-gloss-soft inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[hsl(18,50%,92%)] text-[hsl(18,60%,35%)] text-sm font-medium mb-6"
              data-testid="badge-security-enterprise"
            >
              <Shield className="w-4 h-4" />
              Enterprise-Grade Security
            </div>
            <h1 
              className="text-4xl sm:text-5xl lg:text-6xl font-medium text-[hsl(25,30%,12%)] dark:text-foreground mb-6 leading-tight"
              data-testid="heading-security-hero"
            >
              For the Most{" "}
              <span className="text-[hsl(18,65%,45%)] dark:text-[hsl(18,70%,62%)]">Sensitive Matters</span>
            </h1>
            <p className="text-xl text-[hsl(25,20%,40%)] dark:text-muted-foreground mb-10 leading-relaxed" style={{ fontFamily: "'Lora', Georgia, serif" }}>
              LegalNote keeps your client data safe with world-class security and data privacy measures designed specifically for regulated UK legal practice.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <Button 
                size="lg"
                className="ln-gloss bg-[hsl(18,70%,42%)] text-white font-medium px-8 rounded-full"
                data-testid="button-security-request-access"
                onClick={handleRequestAccess}
              >
                Request Access
              </Button>
              <Button 
                variant="outline"
                size="lg"
                className="ln-gloss ln-gloss-soft border-[hsl(30,20%,80%)] dark:border-border text-[hsl(25,25%,25%)] dark:text-foreground px-8 rounded-full"
                data-testid="button-security-contact"
                asChild
              >
                <a href="mailto:support@legalnote.ai">
                  <Mail className="w-4 h-4 mr-2" />
                  Contact Us
                </a>
              </Button>
            </div>
          </motion.div>
        </div>
      </section>

      <section ref={enterpriseProtectionRef} className="py-20 bg-white dark:bg-background">
        <div className="max-w-7xl mx-auto px-6">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-center mb-16"
          >
            <h2 
              className="text-3xl sm:text-4xl font-medium text-[hsl(25,30%,12%)] dark:text-foreground mb-4"
              data-testid="heading-security-protection"
            >
              Enterprise-Grade Protection
            </h2>
            <p className="text-lg text-[hsl(25,20%,40%)] dark:text-muted-foreground max-w-2xl mx-auto">
              Built from the ground up with security as a foundation, not an afterthought.
            </p>
          </motion.div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            {securityFeatures.map((feature, index) => (
              <motion.div
                key={feature.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, delay: index * 0.1 }}
                className="p-6 rounded-xl bg-[hsl(30,25%,97%)] dark:bg-card border border-[hsl(30,20%,90%)] dark:border-border"
              >
                <div className="w-12 h-12 rounded-lg bg-[hsl(18,50%,90%)] flex items-center justify-center mb-4">
                  <feature.icon className="w-6 h-6 text-[hsl(18,65%,40%)]" />
                </div>
                <h3 className="text-xl font-medium text-[hsl(25,30%,12%)] dark:text-foreground mb-2">{feature.title}</h3>
                <p className="text-[hsl(25,20%,40%)] dark:text-muted-foreground leading-relaxed">{feature.description}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-20 bg-[hsl(30,25%,97%)] dark:bg-background">
        <div className="max-w-7xl mx-auto px-6">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-center mb-16"
          >
            <h2 
              className="text-3xl sm:text-4xl font-medium text-[hsl(25,30%,12%)] dark:text-foreground mb-4"
              data-testid="heading-security-compliance"
            >
              Compliant with Industry Standards
            </h2>
            <p className="text-lg text-[hsl(25,20%,40%)] dark:text-muted-foreground max-w-2xl mx-auto">
              Aligned with the regulatory frameworks that matter for UK legal practice.
            </p>
          </motion.div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {complianceStandards.map((standard, index) => (
              <motion.a
                key={standard.name}
                href={standard.details}
                target="_blank"
                rel="noopener noreferrer"
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, delay: index * 0.1 }}
                className="group p-6 rounded-xl bg-white dark:bg-card border border-[hsl(30,20%,88%)] dark:border-border hover-elevate transition-all text-center"
                data-testid={`link-compliance-${standard.name.toLowerCase().replace(/\s+/g, '-')}`}
              >
                <div className="w-16 h-16 rounded-full bg-[hsl(18,50%,92%)] flex items-center justify-center mx-auto mb-4">
                  <Key className="w-8 h-8 text-[hsl(18,65%,40%)]" />
                </div>
                <h3 className="text-lg font-semibold text-[hsl(25,30%,12%)] dark:text-foreground mb-2">{standard.name}</h3>
                <p className="text-sm text-[hsl(25,20%,45%)] dark:text-muted-foreground">{standard.description}</p>
              </motion.a>
            ))}
          </div>
        </div>
      </section>

      {/* Regulatory Compliance Section - Moved from homepage */}
      <section className="py-20 bg-white dark:bg-background">
        <div className="max-w-7xl mx-auto px-6">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-center mb-12"
          >
            <h2 
              className="text-3xl sm:text-4xl font-medium text-[hsl(25,30%,12%)] dark:text-foreground mb-4"
              data-testid="heading-regulatory-compliance"
            >
              Built to Evidence Professional Judgement
            </h2>
            <p className="text-lg text-[hsl(25,20%,40%)] dark:text-muted-foreground max-w-2xl mx-auto">
              Detailed attendance notes as a core strand of evidencing competent service.
            </p>
          </motion.div>

          <div className="space-y-6">
            {[
              {
                obligation: "SRA Code of Conduct",
                reference: "Paragraph 3.3",
                requirement: "Keep records of decisions and actions relating to client matters",
                howLegalNoteHelps: "Automated attendance notes capture decisions and actions in real-time, linked to the matter record with timestamps.",
                icon: FileCheck,
              },
              {
                obligation: "COLP Expectations",
                reference: "Compliance Officer Role",
                requirement: "Evidence that file management policies are followed across the firm",
                howLegalNoteHelps: "Audit trail with cryptographic signatures provides reviewable evidence of consistent documentation practices.",
                icon: Users,
              },
              {
                obligation: "UK GDPR",
                reference: "Articles 5, 17 & 32",
                requirement: "Data minimisation, right to erasure, and appropriate security measures",
                howLegalNoteHelps: "GDPR-compliant auto-deletion, UK/EU data residency, encryption at rest and in transit, consent documentation.",
                icon: Shield,
              },
              {
                obligation: "PI Insurance Defensibility",
                reference: "Claims Investigation",
                requirement: "Contemporaneous evidence of advice given and instructions received",
                howLegalNoteHelps: "Timestamped, speaker-attributed records created at point of instruction, not reconstructed weeks later.",
                icon: Key,
              },
            ].map((item, index) => (
              <motion.div
                key={item.obligation}
                className="p-6 rounded-xl bg-[hsl(30,25%,97%)] dark:bg-card border border-[hsl(30,20%,90%)] dark:border-border"
                initial={{ opacity: 0, x: index % 2 === 0 ? -20 : 20 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, delay: index * 0.1 }}
              >
                <div className="flex flex-col md:flex-row md:items-start gap-4">
                  <div className="flex-shrink-0">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[hsl(18,55%,88%)] to-[hsl(18,60%,80%)] flex items-center justify-center">
                      <item.icon className="w-6 h-6 text-[hsl(18,65%,42%)]" />
                    </div>
                  </div>
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                      <h3 className="text-lg font-medium text-[hsl(25,30%,12%)] dark:text-foreground">{item.obligation}</h3>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-[hsl(25,30%,92%)] dark:bg-muted text-[hsl(25,30%,40%)] dark:text-muted-foreground">
                        {item.reference}
                      </span>
                    </div>
                    <p className="text-sm text-[hsl(25,20%,50%)] dark:text-muted-foreground mb-3 italic">
                      "{item.requirement}"
                    </p>
                    <p className="text-sm text-[hsl(25,20%,35%)] dark:text-foreground">
                      <span className="font-medium text-[hsl(18,55%,40%)]">How LegalNote helps:</span> {item.howLegalNoteHelps}
                    </p>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-20 bg-[hsl(30,25%,97%)] dark:bg-background">
        <div className="max-w-7xl mx-auto px-6">
          <div className="grid lg:grid-cols-2 gap-16 items-center">
            <motion.div
              initial={{ opacity: 0, x: -20 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
            >
              <h2 
                className="text-3xl sm:text-4xl font-medium text-[hsl(25,30%,12%)] dark:text-foreground mb-6"
                data-testid="heading-security-fundamental"
              >
                Security is Fundamental to Everything We Do
              </h2>
              <p className="text-lg text-[hsl(25,20%,40%)] dark:text-muted-foreground mb-8 leading-relaxed">
                We've built a comprehensive system that protects data at every level, from robust user authentication to vigilant activity monitoring. Our approach combines proven security technologies with rigorous protocols, ensuring that client information remains secure throughout its lifecycle.
              </p>
              <ul className="space-y-4">
                {[
                  "Session timeout with automatic logout after inactivity",
                  "Failed login tracking and suspicious activity detection",
                  "Secure share links with optional password and SMS 2FA",
                  "Input sanitization against XSS, SQL injection, and path traversal",
                  "Content Security Policy and security headers via Helmet",
                  "Rate limiting on authentication and sensitive endpoints"
                ].map((item, i) => (
                  <li key={i} className="flex items-start gap-3">
                    <CheckCircle className="w-5 h-5 text-[hsl(18,65%,45%)] flex-shrink-0 mt-0.5" />
                    <span className="text-[hsl(25,20%,35%)] dark:text-foreground">{item}</span>
                  </li>
                ))}
              </ul>
            </motion.div>
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              className="relative"
            >
              <div className="p-8 rounded-2xl bg-gradient-to-br from-[hsl(20,35%,12%)] to-[hsl(25,30%,8%)] border border-[hsl(20,25%,20%)]">
                <div className="text-center mb-6">
                  <div className="w-20 h-20 rounded-full bg-[hsl(18,70%,50%)] flex items-center justify-center mx-auto mb-4 shadow-lg shadow-[hsl(18,70%,30%)/30]">
                    <Lock className="w-10 h-10 text-white" />
                  </div>
                  <h3 className="text-2xl font-medium text-white" data-testid="heading-black-box">The Black Box</h3>
                  <p className="text-white/50 text-sm mt-2">Indestructible. Immutable. Irrefutable.</p>
                </div>
                <p className="text-white/70 text-center mb-8">
                  Like an aircraft's flight recorder, your documentation survives everything. Three independent systems. One unbreakable chain of evidence.
                </p>
                <div className="space-y-3">
                  {[
                    { layer: "Primary Database", desc: "Continuous replication with point-in-time recovery" },
                    { layer: "Encrypted Storage", desc: "Audio files with AES-256 encryption at rest" },
                    { layer: "Signed Audit Trail", desc: "HMAC-SHA256 cryptographic verification" }
                  ].map((item, i) => (
                    <div key={i} className="flex items-center gap-4 p-4 rounded-lg bg-white/5 border border-white/10">
                      <div className="w-10 h-10 rounded-full bg-[hsl(18,70%,50%)] flex items-center justify-center text-sm font-bold text-white flex-shrink-0">
                        {i + 1}
                      </div>
                      <div>
                        <span className="text-white font-medium block">{item.layer}</span>
                        <span className="text-white/50 text-sm">{item.desc}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-center text-white/40 text-sm mt-6 italic">
                  When the regulator asks, you'll have the answer.
                </p>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      <section className="py-20 bg-[hsl(30,25%,97%)] dark:bg-background">
        <div className="max-w-7xl mx-auto px-6">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-center mb-16"
          >
            <div className="ln-gloss ln-gloss-soft inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[hsl(0,50%,95%)] text-[hsl(0,60%,40%)] text-sm font-medium mb-6">
              <Trash2 className="w-4 h-4" />
              Data Minimisation
            </div>
            <h2 
              className="text-3xl sm:text-4xl font-medium text-[hsl(25,30%,12%)] dark:text-foreground mb-4"
              data-testid="heading-audio-deletion"
            >
              Audio Deleted Within 7 Days
            </h2>
            <p className="text-lg text-[hsl(25,20%,40%)] dark:text-muted-foreground max-w-2xl mx-auto">
              We don't just protect your data. We eliminate it. Audio recordings are automatically purged within 7 days, leaving only the documentation that matters.
            </p>
          </motion.div>

          <div className="grid md:grid-cols-3 gap-8 max-w-5xl mx-auto">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: 0.1 }}
              className="text-center p-8 rounded-xl bg-white dark:bg-card border border-[hsl(30,20%,88%)] dark:border-border"
            >
              <div className="w-16 h-16 rounded-full bg-[hsl(18,50%,92%)] flex items-center justify-center mx-auto mb-6">
                <Clock className="w-8 h-8 text-[hsl(18,65%,40%)]" />
              </div>
              <h3 className="text-xl font-medium text-[hsl(25,30%,12%)] dark:text-foreground mb-3">Automatic Purge</h3>
              <p className="text-[hsl(25,20%,40%)] dark:text-muted-foreground">
                Audio files are automatically and irreversibly deleted after your retention period. No manual intervention required.
              </p>
            </motion.div>
            
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: 0.2 }}
              className="text-center p-8 rounded-xl bg-white dark:bg-card border border-[hsl(30,20%,88%)] dark:border-border"
            >
              <div className="w-16 h-16 rounded-full bg-[hsl(18,50%,92%)] flex items-center justify-center mx-auto mb-6">
                <FileCheck className="w-8 h-8 text-[hsl(18,65%,40%)]" />
              </div>
              <h3 className="text-xl font-medium text-[hsl(25,30%,12%)] dark:text-foreground mb-3">Documentation Preserved</h3>
              <p className="text-[hsl(25,20%,40%)] dark:text-muted-foreground">
                Transcripts, attendance notes, and matter records remain as permanent records. The evidence of your work persists.
              </p>
            </motion.div>
            
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: 0.3 }}
              className="text-center p-8 rounded-xl bg-white dark:bg-card border border-[hsl(30,20%,88%)] dark:border-border"
            >
              <div className="w-16 h-16 rounded-full bg-[hsl(18,50%,92%)] flex items-center justify-center mx-auto mb-6">
                <Shield className="w-8 h-8 text-[hsl(18,65%,40%)]" />
              </div>
              <h3 className="text-xl font-medium text-[hsl(25,30%,12%)] dark:text-foreground mb-3">GDPR Article 5(1)(e)</h3>
              <p className="text-[hsl(25,20%,40%)] dark:text-muted-foreground">
                Storage limitation principle in action. We keep data only as long as necessary. No longer.
              </p>
            </motion.div>
          </div>
        </div>
      </section>

      <section ref={questionsRef} className="py-20 bg-[hsl(20,30%,10%)]">
        <div className="max-w-4xl mx-auto px-6 text-center">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
          >
            <h2 
              className="text-3xl sm:text-4xl font-medium text-white mb-6"
              data-testid="heading-security-questions"
            >
              Questions About Security?
            </h2>
            <p className="text-lg text-white/60 mb-10 max-w-2xl mx-auto">
              Our team is available to discuss your specific security and compliance requirements. We're happy to provide additional documentation for your due diligence process.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <Button 
                size="lg"
                className="ln-gloss ln-gloss-soft bg-white text-[hsl(20,30%,10%)] font-medium px-8 rounded-full"
                data-testid="button-contact-security"
                asChild
              >
                <a href="mailto:support@legalnote.ai">
                  <Mail className="w-4 h-4 mr-2" />
                  Contact Us
                </a>
              </Button>
              <Button 
                size="lg"
                className="ln-gloss bg-[hsl(18,70%,42%)] text-white font-medium px-8 rounded-full"
                data-testid="button-security-cta"
                onClick={() => setShowLeadMagnetForm(true)}
              >
                Request Access
              </Button>
            </div>
          </motion.div>
        </div>
      </section>

      <footer className="relative bg-[hsl(20,30%,10%)] border-t border-[hsl(20,25%,18%)]">
        <div className="max-w-7xl mx-auto px-6 py-16">
          <div className="grid md:grid-cols-4 gap-12 mb-12">
            <div className="md:col-span-2">
              <div className="mb-4">
                <Logo variant="wordmark" size="xl" tone="dark" />
              </div>
              <p className="text-white/50 mb-6 max-w-sm leading-relaxed">
                A compliance-first attendance record system built for regulated UK legal practice. Contemporaneous records that evidence professional judgement.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <div className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs text-white/60">
                  GDPR Compliant
                </div>
                <div className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs text-white/60">
                  SRA Aligned
                </div>
                <div className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs text-white/60">
                  UK Data Centres
                </div>
              </div>
            </div>

            <div>
              <h4 className="font-medium text-white mb-4">Product</h4>
              <ul className="space-y-3 text-sm">
                <li>
                  <Link 
                    href="/#how-it-works"
                    className="text-white/50 hover:text-white transition-colors"
                    data-testid="link-footer-features"
                  >
                    How It Works
                  </Link>
                </li>
                <li>
                  <Link 
                    href="/#pricing"
                    className="text-white/50 hover:text-white transition-colors"
                    data-testid="link-footer-pricing"
                  >
                    Pricing
                  </Link>
                </li>
                <li>
                  <a 
                    href="/security"
                    className="text-white/50 hover:text-white transition-colors"
                    data-testid="link-footer-security" target="_blank" rel="noopener noreferrer">
                    Security
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="font-semibold text-white mb-4">Contact</h4>
              <ul className="space-y-3 text-sm">
                <li>
                  <a 
                    href="mailto:support@legalnote.ai" 
                    className="flex items-center gap-2 text-white/50 hover:text-white transition-colors"
                    data-testid="link-footer-email"
                  >
                    <Mail className="w-4 h-4" />
                    support@legalnote.ai
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="border-t border-white/5 pt-8 flex flex-col sm:flex-row justify-between items-center gap-4">
            <div className="text-sm text-white/40">
              © {new Date().getFullYear()} LegalNote Technologies Ltd. All rights reserved.
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm">
              <a 
                href="/privacy"
                className="text-white/50 hover:text-white transition-colors"
                data-testid="link-footer-privacy" target="_blank" rel="noopener noreferrer">
                Privacy Policy
              </a>
              <a 
                href="/terms"
                className="text-white/50 hover:text-white transition-colors"
                data-testid="link-footer-terms" target="_blank" rel="noopener noreferrer">
                Terms of Service
              </a>
              <a 
                href="/cookies"
                className="text-white/50 hover:text-white transition-colors"
                data-testid="link-footer-cookies" target="_blank" rel="noopener noreferrer">
                Cookie Policy
              </a>
              <a 
                href="/sub-processors"
                className="text-white/50 hover:text-white transition-colors"
                data-testid="link-footer-subprocessors" target="_blank" rel="noopener noreferrer">
                Sub-processors
              </a>
            </div>
          </div>
        </div>
      </footer>

      {/* Floating CTA - Fixed at bottom on mobile */}
      <motion.div 
        className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 md:hidden"
        initial={{ opacity: 0 }}
        animate={{ 
          opacity: showFloatingCTA ? 1 : 0, 
          pointerEvents: showFloatingCTA ? 'auto' : 'none' 
        }}
        transition={{ duration: 0.3 }}
      >
        <Button 
          onClick={handleRequestAccess}
          size="lg"
          className="ln-gloss bg-[hsl(18,70%,42%)] text-white rounded-full shadow-2xl"
          data-testid="button-security-floating-cta"
        >
          Request Early Access
        </Button>
      </motion.div>

      <EarlyAccessForm
        open={showEarlyAccessForm}
        onOpenChange={setShowEarlyAccessForm}
        source="security_page"
      />

      <LeadMagnetForm
        open={showLeadMagnetForm}
        onOpenChange={setShowLeadMagnetForm}
      />
    </div>
  );
}
