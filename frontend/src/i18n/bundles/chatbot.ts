type LocalizedShape<T> = {
  readonly [K in keyof T]: T[K] extends string ? string : LocalizedShape<T[K]>;
};

// Keep every line short and plain: many users read little.
const en = {
  chatbot: {
    open: "Chat with AsliJobs Assistant",
    title: "AsliJobs Assistant",
    subtitle: "Ask about jobs or AsliJobs",
    close: "Close chat",
    newChat: "New chat",
    placeholder: "Type your question…",
    send: "Send",
    thinking: "Thinking…",
    greeting: {
      visitor: "Hi! I can find jobs for you and answer questions about AsliJobs. What are you looking for?",
      seeker: "Hi! I can find jobs that match your profile, apply for you and show your applications.",
      employer: "Hi! I can show your jobs and applications, and answer questions about hiring on AsliJobs.",
    },
    starters: {
      visitor1: "Driver jobs near me",
      visitor2: "Work from home jobs",
      visitor3: "How do I register?",
      visitor4: "How do I post a job?",
      seeker1: "Jobs that match my profile",
      seeker2: "Show my applications",
      seeker3: "My saved jobs",
      employer1: "How are my jobs doing?",
      employer2: "Which jobs have new applications?",
      employer3: "How much does posting cost?",
    },
    viewJob: "View job",
    confirm: {
      title: "Apply to this job?",
      yes: "Yes, apply",
      no: "Not now",
      applying: "Applying…",
      done: "Applied to {title}. The employer can now see your application.",
      cancelled: "Okay, I did not apply.",
      failed: "Could not apply: {error}",
    },
    errors: {
      busy: "Too many messages. Please wait a minute.",
      limit: "You have reached today's chat limit. Please try again tomorrow.",
      off: "The assistant is not available right now.",
      generic: "Something went wrong. Please try again.",
    },
    degraded: "The assistant is busy, so this answer comes from our help pages.",
    disclaimer: "AI answers can be wrong. Check job details before you apply.",
  },
};

type ChatbotCatalog = LocalizedShape<typeof en>;

const hi: ChatbotCatalog = {
  chatbot: {
    open: "AsliJobs सहायक से बात करें",
    title: "AsliJobs सहायक",
    subtitle: "नौकरी या AsliJobs के बारे में पूछें",
    close: "चैट बंद करें",
    newChat: "नई चैट",
    placeholder: "अपना सवाल लिखें…",
    send: "भेजें",
    thinking: "सोच रहा हूँ…",
    greeting: {
      visitor: "नमस्ते! मैं आपके लिए नौकरी खोज सकता हूँ और AsliJobs के बारे में सवालों के जवाब दे सकता हूँ। आप क्या ढूँढ रहे हैं?",
      seeker: "नमस्ते! मैं आपकी प्रोफ़ाइल के हिसाब से नौकरी खोज सकता हूँ, आवेदन कर सकता हूँ और आपके आवेदन दिखा सकता हूँ।",
      employer: "नमस्ते! मैं आपकी नौकरियाँ और आवेदन दिखा सकता हूँ, और भर्ती के बारे में सवालों के जवाब दे सकता हूँ।",
    },
    starters: {
      visitor1: "मेरे पास ड्राइवर की नौकरी",
      visitor2: "घर से काम वाली नौकरी",
      visitor3: "रजिस्टर कैसे करें?",
      visitor4: "नौकरी कैसे पोस्ट करें?",
      seeker1: "मेरी प्रोफ़ाइल के लायक नौकरियाँ",
      seeker2: "मेरे आवेदन दिखाओ",
      seeker3: "मेरी सेव की गई नौकरियाँ",
      employer1: "मेरी नौकरियाँ कैसी चल रही हैं?",
      employer2: "किन नौकरियों में नए आवेदन आए?",
      employer3: "नौकरी पोस्ट करने का खर्च कितना है?",
    },
    viewJob: "नौकरी देखें",
    confirm: {
      title: "इस नौकरी के लिए आवेदन करें?",
      yes: "हाँ, आवेदन करें",
      no: "अभी नहीं",
      applying: "आवेदन हो रहा है…",
      done: "{title} के लिए आवेदन हो गया। अब नियोक्ता आपका आवेदन देख सकता है।",
      cancelled: "ठीक है, मैंने आवेदन नहीं किया।",
      failed: "आवेदन नहीं हो सका: {error}",
    },
    errors: {
      busy: "बहुत सारे संदेश। कृपया एक मिनट रुकें।",
      limit: "आज की चैट सीमा पूरी हो गई। कृपया कल फिर कोशिश करें।",
      off: "सहायक अभी उपलब्ध नहीं है।",
      generic: "कुछ गलत हो गया। कृपया फिर से कोशिश करें।",
    },
    degraded: "सहायक अभी व्यस्त है, इसलिए यह जवाब हमारे सहायता पेजों से है।",
    disclaimer: "AI के जवाब गलत हो सकते हैं। आवेदन से पहले नौकरी की जानकारी जाँच लें।",
  },
};

// Telugu, Tamil, Kannada and Malayalam fall back to English until translated.
// The assistant itself still replies in the site language.
const none = {} as Partial<ChatbotCatalog>;

export const chatbotBundle = { en, hi, te: none, ta: none, kn: none, ml: none } as const;
