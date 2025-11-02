const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

// Import our filters
const {
  trigramFilter,
  dominantCharacterFilter,
  characterRepetitionFilter,
  wordToCharacterRatioFilter,
  dominantWordFilter,
  wordRepetitionFilter,
  purePunctuationFilter,
  shortTextLengthFilter,
  detectLanguage,
  getModelForLanguage
} = require('./src/filters.js');

const PORT = process.env.PORT || 3000;

// Pre-initialize filters array to avoid repeated object creation
const FILTERS = [
  { name: 'Trigram Filter', func: trigramFilter },
  { name: 'Dominant Character Filter', func: dominantCharacterFilter },
  { name: 'Character Repetition Filter', func: characterRepetitionFilter },
  { name: 'Word to Character Ratio Filter', func: wordToCharacterRatioFilter },
  { name: 'Dominant Word Filter', func: dominantWordFilter },
  { name: 'Word Repetition Filter', func: wordRepetitionFilter },
  { name: 'Pure Punctuation Filter', func: purePunctuationFilter },
  { name: 'Short Text Length Filter', func: shortTextLengthFilter }
];

function testText(text) {
  // Detect language first
  const detectedLanguage = detectLanguage(text);
  
  // Get language name for display
  // Handle formats like "EN", "FR or ES", "EN or ES or FR", or "XX"
  let languageCode = detectedLanguage;
  
  if (detectedLanguage === 'XX') {
    languageCode = 'Unknown';
  } else if (typeof detectedLanguage === 'string' && detectedLanguage.includes(' or ')) {
    // Convert "FR or ES" to "French or Spanish"
    const langNames = {
      'EN': 'English',
      'ES': 'Spanish',
      'FR': 'French'
    };
    languageCode = detectedLanguage.split(' or ').map(code => langNames[code.trim()] || code.trim()).join(' or ');
  } else {
    // Single language code
    if (detectedLanguage === 'EN') languageCode = 'English';
    else if (detectedLanguage === 'ES') languageCode = 'Spanish';
    else if (detectedLanguage === 'FR') languageCode = 'French';
    else languageCode = 'Unknown';
  }
  
  // Get the appropriate model for the detected language
  const languageModel = getModelForLanguage(detectedLanguage);
  
  const flaggedBy = [];
  
  for (const filter of FILTERS) {
    try {
      // Use language-specific model for trigram filter
      let shouldFilter = false;
      if (filter.name === 'Trigram Filter') {
        shouldFilter = filter.func(text, { model: languageModel });
      } else {
        shouldFilter = filter.func(text);
      }
      
      if (shouldFilter) {
        let details = '';
        
        // Add specific details for certain filters
        switch (filter.name) {
          case 'Dominant Character Filter':
            const charCount = {};
            const totalChars = text.replace(/\s/g, '').length;
            for (const char of text.replace(/\s/g, '')) {
              charCount[char] = (charCount[char] || 0) + 1;
            }
            const maxCount = Math.max(...Object.values(charCount));
            const dominantChar = Object.keys(charCount).find(char => charCount[char] === maxCount);
            const percentage = (maxCount / totalChars) * 100;
            details = `'${dominantChar}' appears ${percentage.toFixed(1)}% of the time`;
            break;
            
          case 'Character Repetition Filter':
            let maxConsecutive = 1;
            let currentConsecutive = 1;
            let repeatedChar = text[0];
            for (let i = 1; i < text.length; i++) {
              if (text[i] === text[i-1]) {
                currentConsecutive++;
                if (currentConsecutive > maxConsecutive) {
                  maxConsecutive = currentConsecutive;
                  repeatedChar = text[i];
                }
              } else {
                currentConsecutive = 1;
              }
            }
            details = `'${repeatedChar}' repeated ${maxConsecutive} times consecutively`;
            break;
            
          case 'Word to Character Ratio Filter':
            const words = text.trim().split(/\s+/).filter(word => word.length > 0);
            const avgWordLength = text.length / words.length;
            details = `Average word length: ${avgWordLength.toFixed(1)} characters`;
            break;
            
          case 'Word Repetition Filter':
            const wordArray = text.trim().split(/[\s.,!?;:"'()\[\]{}\-]+/).filter(word => word.length > 0);
            const lowerCaseWords = wordArray.map(word => word.toLowerCase());
            let maxConsecutiveCount = 1;
            let currentCount = 1;
            let currentWord = lowerCaseWords[0];
            let maxRepeatedWord = currentWord;
            
            for (let i = 1; i < lowerCaseWords.length; i++) {
              if (lowerCaseWords[i] === currentWord) {
                currentCount++;
                if (currentCount > maxConsecutiveCount) {
                  maxConsecutiveCount = currentCount;
                  maxRepeatedWord = currentWord;
                }
              } else {
                currentWord = lowerCaseWords[i];
                currentCount = 1;
              }
            }
            
            const repeatedWordCount = lowerCaseWords.filter(word => word === maxRepeatedWord).length;
            const percentageOfText = (repeatedWordCount / lowerCaseWords.length) * 100;
            details = `'${maxRepeatedWord}' repeated ${maxConsecutiveCount} times (${percentageOfText.toFixed(1)}% of text)`;
            break;
        }
        
        flaggedBy.push({
          name: filter.name,
          details: details
        });
      }
    } catch (error) {
      console.error(`Error in ${filter.name}:`, error);
    }
  }
  
  return {
    language: languageCode, // Language name: English, Spanish, French, or Unknown
    isNonsense: flaggedBy.length > 0,
    flaggedBy: flaggedBy
  };
}

function serveFile(filePath, res) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('File not found');
      return;
    }
    
    const ext = path.extname(filePath);
    let contentType = 'text/html';
    
    switch (ext) {
      case '.js':
        contentType = 'application/javascript';
        break;
      case '.css':
        contentType = 'text/css';
        break;
      case '.json':
        contentType = 'application/json';
        break;
      case '.png':
        contentType = 'image/png';
        break;
      case '.jpg':
      case '.jpeg':
        contentType = 'image/jpeg';
        break;
      case '.gif':
        contentType = 'image/gif';
        break;
      case '.svg':
        contentType = 'image/svg+xml';
        break;
    }
    
    // Add caching headers for static files
    res.writeHead(200, { 
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=3600' // Cache for 1 hour
    });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;
  
  // Enable CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  
  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }
  
  if (pathname === '/' || pathname === '/index.html') {
    serveFile(path.join(__dirname, 'index.html'), res);
  } else if (pathname === '/api/test') {
    if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => {
        body += chunk.toString();
      });
      
      req.on('end', () => {
        try {
          const { text } = JSON.parse(body);
          // Ensure text is a string
          const textToTest = typeof text === 'string' ? text : String(text || '');
          const result = testText(textToTest);
          
          res.writeHead(200, { 
            'Content-Type': 'application/json',
            'Cache-Control': 'no-cache' // Don't cache API responses
          });
          res.end(JSON.stringify(result));
        } catch (error) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid JSON' }));
        }
      });
    } else {
      res.writeHead(405);
      res.end('Method not allowed');
    }
  } else if (pathname === '/api/test-bulk') {
    if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => {
        body += chunk.toString();
      });
      
      req.on('end', () => {
        try {
          const { texts } = JSON.parse(body);
          
          if (!Array.isArray(texts)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Expected array of texts' }));
            return;
          }
          
          // Process all texts in parallel
          const results = texts.map(textObj => {
            try {
              const result = testText(textObj.text);
              return {
                text: textObj.text,
                rowNumber: textObj.rowNumber,
                isNonsense: result.isNonsense,
                flaggedBy: result.flaggedBy,
                language: result.language || 'Unknown',
                error: null
              };
            } catch (error) {
              return {
                text: textObj.text,
                rowNumber: textObj.rowNumber,
                isNonsense: false,
                flaggedBy: [],
                language: 'Unknown',
                error: 'Failed to test text'
              };
            }
          });
          
          res.writeHead(200, { 
            'Content-Type': 'application/json',
            'Cache-Control': 'no-cache'
          });
          res.end(JSON.stringify({ results }));
        } catch (error) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid JSON' }));
        }
      });
    } else {
      res.writeHead(405);
      res.end('Method not allowed');
    }
  } else if (pathname.startsWith('/public/')) {
    // Serve static files from public directory
    const filePath = path.join(__dirname, pathname);
    serveFile(filePath, res);
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}/`);
  console.log('Open your browser and navigate to the URL above to use the terminal interface.');
});
