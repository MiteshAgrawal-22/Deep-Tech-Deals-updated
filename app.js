// Global variables
let allDeals = [];
let filteredDeals = [];
let autoRefreshInterval = null;
let charts = {};
let selectedFilters = {
    country: [],
    stage: [],
    sector: [],
    week: []
};

// CRITICAL: Fetch guards to prevent infinite loops
let isFetching = false;
let lastFetchTime = 0;
let hasInitialized = false;
const MIN_FETCH_INTERVAL = 5000; // 5 seconds minimum between fetches

const SHEET_ID = '1D4MLWQM7w6QZHg5BAFoPXKtWDSymjETzAaCYDKlZvRg';
const DIRECT_CSV = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=0`;
const CORS_PROXY = 'https://api.allorigins.win/raw?url=';
const PROXIED_URL = CORS_PROXY + encodeURIComponent(DIRECT_CSV);
const AUTO_REFRESH_INTERVAL = 30000; // 30 seconds

// Chart colors
const CHART_COLORS = ['#1FB8CD', '#FFC185', '#B4413C', '#ECEBD5', '#5D878F', '#DB4545', '#D2BA4C', '#964325', '#944454', '#13343B'];

// Initialize dashboard - ONLY ONCE
document.addEventListener('DOMContentLoaded', async () => {
    if (hasInitialized) {
        console.log('⏸️ Already initialized, skipping...');
        return;
    }
    hasInitialized = true;
    
    console.log('🚀 Initializing dashboard...');
    initializeEventListeners();
    await refreshData();
});

function initializeEventListeners() {
    // Refresh button
    document.getElementById('refreshBtn').addEventListener('click', () => {
        refreshData();
    });

    // Search input
    document.getElementById('searchInput').addEventListener('input', debounce((e) => {
        applyFilters();
    }, 300));

    // Multi-select filter buttons
    setupMultiSelectFilter('country');
    setupMultiSelectFilter('stage');
    setupMultiSelectFilter('sector');
    setupMultiSelectFilter('week');
    
    // Reset button
    document.getElementById('resetBtn').addEventListener('click', () => {
        resetAllFilters();
    });
    
    // Export button
    document.getElementById('exportBtn').addEventListener('click', () => {
        exportToCSV();
    });
    
    // Settings button
    document.getElementById('settingsBtn').addEventListener('click', () => {
        alert('Settings functionality coming soon!');
    });

    // Close dropdowns when clicking outside
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.multi-select-wrapper')) {
            closeAllDropdowns();
        }
    });

    // Table sorting
    document.querySelectorAll('.sortable').forEach(th => {
        th.addEventListener('click', () => {
            const sortKey = th.dataset.sort;
            sortTable(sortKey);
        });
    });
}

// FIXED: Fetch with guards to prevent infinite loops
async function refreshData() {
    const now = Date.now();
    
    // Prevent rapid refetches
    if (isFetching) {
        console.log('⏸️ Already fetching, skipping...');
        return;
    }
    
    if (now - lastFetchTime < MIN_FETCH_INTERVAL) {
        console.log(`⏸️ Too soon (${Math.floor((now - lastFetchTime) / 1000)}s ago), skipping...`);
        return;
    }
    
    isFetching = true;
    lastFetchTime = now;
    
    const refreshBtn = document.getElementById('refreshBtn');
    refreshBtn.classList.add('rotating');
    
    console.log('🔄 Fetching sheet data...');
    
    try {
        const deals = await fetchSheetData();
        if (deals && deals.length > 0) {
            allDeals = deals;
            filteredDeals = [...allDeals];
            updateDashboard();
            showDashboard();
            updateLastUpdated();
            updateSyncStatus('success');
            console.log(`✅ Dashboard updated with ${deals.length} deals`);
        } else {
            throw new Error('No data received');
        }
    } catch (error) {
        console.error('❌ Refresh failed:', error);
        
        // Use fallback data if no cached data
        if (allDeals.length === 0) {
            console.log('📦 Using fallback data from snapshot');
            allDeals = useFallbackData();
            filteredDeals = [...allDeals];
            updateDashboard();
            showDashboard();
            updateSyncStatus('fallback');
        } else {
            console.log('📦 Using cached data');
            updateSyncStatus('cached');
        }
    } finally {
        isFetching = false;
        refreshBtn.classList.remove('rotating');
    }
}

// WORKING SOLUTION: Try direct, then proxy, then fallback
async function fetchSheetData() {
    // Try direct first (fastest if it works)
    try {
        const response = await fetch(DIRECT_CSV, { 
            mode: 'cors',
            headers: { 'Accept': 'text/csv' }
        });
        
        if (response.ok) {
            const csvText = await response.text();
            console.log('✅ Direct fetch successful');
            return parseCSV(csvText);
        }
    } catch (directError) {
        console.log('⚠️ Direct fetch blocked, trying proxy...');
        
        // Try with proxy
        try {
            const response = await fetch(PROXIED_URL);
            if (response.ok) {
                const csvText = await response.text();
                console.log('✅ Proxy fetch successful');
                return parseCSV(csvText);
            }
        } catch (proxyError) {
            console.error('❌ Both methods failed');
            return useFallbackData();
        }
    }
    
    return useFallbackData();
}



// Parse CSV data
function parseCSV(csvText) {
    const lines = csvText.trim().split('\n');
    if (lines.length < 2) return [];
    
    const headers = lines[0].split(',').map(h => h.trim().replace(/"/g, ''));
    const deals = [];
    
    for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        
        const values = parseCSVLine(line);
        const deal = {};
        
        headers.forEach((header, idx) => {
            let value = values[idx] || '';
            value = value.trim().replace(/^"|"$/g, '');
            deal[header] = value;
        });
        
        // Map to expected field names
        const mappedDeal = {
            company: deal['Company'] || '',
            country: deal['Country'] || '',
            stage: deal['Stage'] || '',
            amount: parseFloat(deal['Amount ($M)'] || 0),
            sector: deal['Sector'] || '',
            investors: deal['Investors'] || '',
            week: deal['Week'] || ''
        };
        
        if (mappedDeal.company) {
            deals.push(mappedDeal);
        }
    }
    
    console.log(`📊 Parsed ${deals.length} deals`);
    return deals;
}

// Parse CSV line (handles quoted fields with commas)
function parseCSVLine(line) {
    const result = [];
    let current = '';
    let inQuotes = false;
    
    for (let i = 0; i < line.length; i++) {
        const char = line[i];
        
        if (char === '"') {
            inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
            result.push(current);
            current = '';
        } else {
            current += char;
        }
    }
    result.push(current);
    
    return result.map(val => val.replace(/^"|"$/g, ''));
}





// Update sync status indicator
function updateSyncStatus(status) {
    const statusBadge = document.querySelector('.status-badge.live');
    
    if (!statusBadge) return;
    
    switch(status) {
        case 'success':
            statusBadge.innerHTML = '<span class="status-dot"></span>Live Data';
            statusBadge.style.color = '#ffffff';
            break;
        case 'cached':
            statusBadge.innerHTML = '🟡 Cached Data';
            statusBadge.style.color = '#fbbf24';
            break;
        case 'fallback':
            statusBadge.innerHTML = '📦 Fallback Data';
            statusBadge.style.color = '#fbbf24';
            break;
        case 'error':
            statusBadge.innerHTML = '🔴 Sync Error';
            statusBadge.style.color = '#ef4444';
            break;
    }
}

// Fallback data - REAL data from sheet snapshot
function useFallbackData() {
    console.log('📦 Using fallback data from snapshot');
    return [
        {company: 'Reflection', country: 'USA', stage: 'Series B', amount: 2000, sector: 'AI', week: '41', investors: 'NVIDIA, DST, Lightspeed'},
        {company: 'Base Power', country: 'USA', stage: 'Series C', amount: 1000, sector: 'Energy', week: '41', investors: 'Addition, CapitalG'},
        {company: 'Stoke Space', country: 'USA', stage: 'Series D', amount: 510, sector: 'Space Tech', week: '41', investors: 'US Innovative Technology Fund'},
        {company: 'QumulusAI', country: 'USA', stage: 'Credit Facility', amount: 500, sector: 'AI Infrastructure', week: '41', investors: 'Permian Labs'},
        {company: 'Expedition Therapeutics', country: 'USA', stage: 'Series A', amount: 165, sector: 'Biotech', week: '41', investors: 'Sofinnova Investments'},
        {company: 'Arthrosi', country: 'USA', stage: 'Series E', amount: 153, sector: 'Biotech', week: '41', investors: 'Prime Eight Capital'},
        {company: 'EvenUp', country: 'USA', stage: 'Series E', amount: 150, sector: 'Legal Tech', week: '41', investors: 'Bessemer, REV'},
        {company: 'Empower Semiconductor', country: 'USA', stage: 'Series D', amount: 140, sector: 'Semiconductor', week: '41', investors: 'Fidelity Management'},
        {company: 'Nilo Therapeutics', country: 'USA', stage: 'Series A', amount: 101, sector: 'Biotech', week: '41', investors: 'The Column Group'},
        {company: 'NanoPhoria Bio', country: 'Italy', stage: 'Series A', amount: 98, sector: 'Biotech', week: '41', investors: 'XGEN Venture'},
        {company: 'Trogenix', country: 'UK', stage: 'Series A', amount: 95, sector: 'Biotech', week: '41', investors: 'N/A'},
        {company: 'DualEntry', country: 'USA', stage: 'Series A', amount: 90, sector: 'Enterprise Tech', week: '41', investors: 'N/A'},
        {company: 'HavocAI', country: 'USA', stage: 'Series B', amount: 85, sector: 'Defense Tech', week: '41', investors: 'N/A'},
        {company: 'Corvus Energy', country: 'Norway', stage: 'Growth', amount: 60, sector: 'CleanTech', week: '41', investors: 'N/A'},
        {company: 'Filigran', country: 'France', stage: 'Series C', amount: 58, sector: 'Cybersecurity', week: '41', investors: 'N/A'},
        {company: 'ImmunoVec', country: 'USA', stage: 'Grant', amount: 40.7, sector: 'Biotech', week: '41', investors: 'N/A'},
        {company: 'Affinia Therapeutics', country: 'USA', stage: 'Series C', amount: 40, sector: 'Gene Therapy', week: '41', investors: 'N/A'},
        {company: 'Jupiter Endovascular', country: 'USA', stage: 'Series B', amount: 40, sector: 'MedTech', week: '41', investors: 'N/A'},
        {company: 'Moonlake AI', country: 'USA', stage: 'Seed', amount: 28, sector: 'AI', week: '41', investors: 'N/A'},
        {company: 'Quilter', country: 'USA', stage: 'Series B', amount: 25, sector: 'AI', week: '41', investors: 'N/A'},
        {company: 'Oath Surgical', country: 'USA', stage: 'Series A', amount: 24, sector: 'MedTech', week: '41', investors: 'N/A'},
        {company: 'MediView XR', country: 'USA', stage: 'Series A', amount: 24, sector: 'MedTech', week: '41', investors: 'N/A'},
        {company: 'Aerska', country: 'Ireland', stage: 'Seed', amount: 21, sector: 'Biotech', week: '41', investors: 'N/A'},
        {company: 'AeroRx Therapeutics', country: 'USA', stage: 'Series A', amount: 21, sector: 'Biotech', week: '41', investors: 'N/A'},
        {company: 'Membrion', country: 'USA', stage: 'Series B1', amount: 20, sector: 'CleanTech', week: '41', investors: 'N/A'},
        {company: 'Hoverfly Technologies', country: 'USA', stage: 'Series B', amount: 20, sector: 'Defense Tech', week: '41', investors: 'N/A'},
        {company: 'EF Polymer', country: 'India', stage: 'Series B', amount: 17.8, sector: 'AgTech', week: '41', investors: 'N/A'},
        {company: 'Realm.Security', country: 'USA', stage: 'Series A', amount: 15, sector: 'Cybersecurity', week: '41', investors: 'N/A'},
        {company: 'Energy Robotics', country: 'Germany', stage: 'Series A', amount: 13.5, sector: 'Robotics', week: '41', investors: 'N/A'},
        {company: 'Eradivir', country: 'USA', stage: 'Funding', amount: 10, sector: 'Biotech', week: '41', investors: 'N/A'},
        {company: 'Tycho AI', country: 'USA', stage: 'Series A', amount: 10, sector: 'Defense Tech', week: '41', investors: 'N/A'},
        {company: 'Celaid Therapeutics', country: 'Japan', stage: 'Series B', amount: 7.2, sector: 'Biotech', week: '41', investors: 'N/A'},
        {company: 'HyperSpectral', country: 'USA', stage: 'Series A-2', amount: 7, sector: 'AI', week: '41', investors: 'N/A'},
        {company: 'Climax Foods', country: 'USA', stage: 'Series A', amount: 6.5, sector: 'FoodTech', week: '41', investors: 'N/A'},
        {company: 'Kneu Health', country: 'UK', stage: 'Seed', amount: 5.6, sector: 'HealthTech', week: '41', investors: 'N/A'},
        {company: 'Neuronoff', country: 'USA', stage: 'Funding', amount: 4.5, sector: 'MedTech', week: '41', investors: 'N/A'},
        {company: 'Asterix Foods', country: 'Israel', stage: 'Seed', amount: 4.2, sector: 'FoodTech', week: '41', investors: 'N/A'},
        {company: 'Talion Cyber Security', country: 'UK', stage: 'Growth', amount: 2.7, sector: 'Cybersecurity', week: '41', investors: 'N/A'},
        {company: 'SafeHill', country: 'USA', stage: 'Pre-Seed', amount: 2.6, sector: 'Cybersecurity', week: '41', investors: 'N/A'},
        {company: 'HTMS', country: 'UK', stage: 'Funding', amount: 1.75, sector: 'Materials', week: '41', investors: 'N/A'},
        {company: 'aXenic', country: 'UK', stage: 'Equity', amount: 0.67, sector: 'Space Tech', week: '41', investors: 'N/A'}
    ];
}

// Update dashboard
function updateDashboard() {
    updateKPIs();
    populateFilters();
    renderCharts();
    renderDealsTable();
}

// Update KPIs
function updateKPIs() {
    const totalDeals = allDeals.length;
    const totalCapital = allDeals.reduce((sum, deal) => sum + deal.amount, 0);
    const avgDeal = totalCapital / totalDeals;
    const sortedAmounts = [...allDeals].map(d => d.amount).sort((a, b) => a - b);
    const medianDeal = sortedAmounts[Math.floor(sortedAmounts.length / 2)];
    const megaDeals = allDeals.filter(d => d.amount >= 100).length;

    document.getElementById('totalDeals').textContent = totalDeals;
    document.getElementById('totalDealsHeader').textContent = totalDeals;
    document.getElementById('totalCapital').textContent = formatCapital(totalCapital);
    document.getElementById('avgDeal').textContent = `$${avgDeal.toFixed(0)}M`;
    document.getElementById('medianDeal').textContent = `$${medianDeal.toFixed(0)}M`;
    document.getElementById('megaDeals').textContent = megaDeals;
}

// Format capital
function formatCapital(amount) {
    if (amount >= 1000) {
        return `$${(amount / 1000).toFixed(2)}B`;
    }
    return `$${amount.toFixed(1)}M`;
}

// Populate filter dropdowns
function populateFilters() {
    const countries = [...new Set(allDeals.map(d => d.country))].filter(c => c).sort();
    const stages = [...new Set(allDeals.map(d => d.stage))].filter(s => s).sort();
    const sectors = [...new Set(allDeals.map(d => d.sector))].filter(s => s).sort();
    const weeks = [...new Set(allDeals.map(d => d.week))].filter(w => w).sort();

    populateMultiSelect('country', countries);
    populateMultiSelect('stage', stages);
    populateMultiSelect('sector', sectors);
    populateMultiSelect('week', weeks);
}

// Setup multi-select filter
function setupMultiSelectFilter(filterType) {
    const btn = document.getElementById(`${filterType}FilterBtn`);
    const dropdown = document.getElementById(`${filterType}FilterDropdown`);

    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = dropdown.style.display === 'block';
        closeAllDropdowns();
        dropdown.style.display = isOpen ? 'none' : 'block';
    });
}

function closeAllDropdowns() {
    document.querySelectorAll('.multi-select-dropdown').forEach(dropdown => {
        dropdown.style.display = 'none';
    });
}

// Populate multi-select dropdown
function populateMultiSelect(filterType, options) {
    const dropdown = document.getElementById(`${filterType}FilterDropdown`);
    const content = dropdown.querySelector('.multi-select-content');
    content.innerHTML = '';

    // Add "All" option
    const allOption = createMultiSelectOption('All', 'all', filterType, true);
    content.appendChild(allOption);

    // Add individual options
    options.forEach(option => {
        const optionElement = createMultiSelectOption(option, option, filterType, false);
        content.appendChild(optionElement);
    });

    updateFilterButtonText(filterType);
}

function createMultiSelectOption(label, value, filterType, isAll) {
    const option = document.createElement('div');
    option.className = `multi-select-option ${isAll ? 'all-option' : ''}`;
    option.dataset.value = value;
    option.dataset.filterType = filterType;

    const checkbox = document.createElement('div');
    checkbox.className = 'multi-select-checkbox';

    const labelElement = document.createElement('span');
    labelElement.className = 'multi-select-label';
    labelElement.textContent = label;

    option.appendChild(checkbox);
    option.appendChild(labelElement);

    option.addEventListener('click', (e) => {
        e.stopPropagation();
        handleMultiSelectClick(filterType, value, isAll);
    });

    return option;
}

function handleMultiSelectClick(filterType, value, isAll) {
    if (isAll) {
        // Toggle all options
        const allSelected = selectedFilters[filterType].length > 0;
        selectedFilters[filterType] = [];
        
        // Update UI
        const dropdown = document.getElementById(`${filterType}FilterDropdown`);
        dropdown.querySelectorAll('.multi-select-option').forEach(opt => {
            if (allSelected) {
                opt.classList.remove('checked');
            } else {
                opt.classList.add('checked');
            }
        });
    } else {
        // Toggle individual option
        const index = selectedFilters[filterType].indexOf(value);
        const option = document.querySelector(`[data-filter-type="${filterType}"][data-value="${value}"]`);
        
        if (index > -1) {
            selectedFilters[filterType].splice(index, 1);
            option.classList.remove('checked');
        } else {
            selectedFilters[filterType].push(value);
            option.classList.add('checked');
        }

        // Update "All" checkbox
        const allOption = document.querySelector(`[data-filter-type="${filterType}"][data-value="all"]`);
        if (selectedFilters[filterType].length === 0) {
            allOption.classList.add('checked');
        } else {
            allOption.classList.remove('checked');
        }
    }

    updateFilterButtonText(filterType);
    applyFilters();
}

function updateFilterButtonText(filterType) {
    const btn = document.getElementById(`${filterType}FilterBtn`);
    const count = selectedFilters[filterType].length;
    const labelMap = {
        country: 'All Countries',
        stage: 'All Stages',
        sector: 'All Sectors',
        week: 'All Weeks'
    };
    const label = labelMap[filterType] || filterType;
    
    if (count === 0) {
        btn.textContent = label;
    } else {
        const shortLabel = label.replace('All ', '');
        btn.textContent = `${shortLabel} (${count})`;
    }
}

// Apply filters
function applyFilters() {
    const searchTerm = document.getElementById('searchInput').value.toLowerCase();

    filteredDeals = allDeals.filter(deal => {
        // Search across multiple fields
        const matchesSearch = !searchTerm || 
            deal.company.toLowerCase().includes(searchTerm) ||
            (deal.investors && deal.investors.toLowerCase().includes(searchTerm)) ||
            deal.sector.toLowerCase().includes(searchTerm);
        
        // Multi-select filters: if none selected, match all; otherwise match any selected
        const matchesCountry = selectedFilters.country.length === 0 || 
                               selectedFilters.country.includes(deal.country);
        const matchesStage = selectedFilters.stage.length === 0 || 
                            selectedFilters.stage.includes(deal.stage);
        const matchesSector = selectedFilters.sector.length === 0 || 
                             selectedFilters.sector.includes(deal.sector);
        const matchesWeek = selectedFilters.week.length === 0 || 
                           selectedFilters.week.includes(deal.week);

        return matchesSearch && matchesCountry && matchesStage && matchesSector && matchesWeek;
    });

    renderDealsTable();
}

// Reset all filters
function resetAllFilters() {
    // Clear all selected filters
    selectedFilters = {
        country: [],
        stage: [],
        sector: [],
        week: []
    };
    
    // Clear search input
    document.getElementById('searchInput').value = '';
    
    // Update all filter button texts
    updateFilterButtonText('country');
    updateFilterButtonText('stage');
    updateFilterButtonText('sector');
    updateFilterButtonText('week');
    
    // Update all checkboxes
    document.querySelectorAll('.multi-select-option').forEach(opt => {
        if (opt.dataset.value === 'all') {
            opt.classList.add('checked');
        } else {
            opt.classList.remove('checked');
        }
    });
    
    // Reapply filters (which will show all data)
    applyFilters();
}

// Export to CSV
function exportToCSV() {
    const headers = ['Company', 'Country', 'Stage', 'Amount ($M)', 'Sector', 'Investors', 'Date', 'Week'];
    const rows = filteredDeals.map(deal => [
        deal.company,
        deal.country,
        deal.stage,
        deal.amount,
        deal.sector,
        deal.investors || '',
        deal.date || '',
        deal.week || ''
    ]);
    
    let csvContent = headers.join(',') + '\n';
    rows.forEach(row => {
        csvContent += row.map(cell => `"${cell}"`).join(',') + '\n';
    });
    
    // Create download link
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `deep_tech_deals_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

// Sort table
let currentSort = { key: 'amount', direction: 'desc' };

function sortTable(key) {
    if (currentSort.key === key) {
        currentSort.direction = currentSort.direction === 'asc' ? 'desc' : 'asc';
    } else {
        currentSort.key = key;
        currentSort.direction = key === 'amount' ? 'desc' : 'asc';
    }

    filteredDeals.sort((a, b) => {
        let aVal = a[key];
        let bVal = b[key];

        if (typeof aVal === 'string') {
            aVal = aVal.toLowerCase();
            bVal = bVal.toLowerCase();
        }

        if (aVal < bVal) return currentSort.direction === 'asc' ? -1 : 1;
        if (aVal > bVal) return currentSort.direction === 'asc' ? 1 : -1;
        return 0;
    });

    renderDealsTable();
}

// Render deals table
function renderDealsTable() {
    const tbody = document.getElementById('dealsTableBody');
    tbody.innerHTML = '';

    filteredDeals.forEach(deal => {
        const tr = document.createElement('tr');
        if (deal.amount >= 100) {
            tr.classList.add('mega-deal');
        }

        tr.innerHTML = `
            <td><strong>${deal.company}</strong></td>
            <td>${deal.country}</td>
            <td>${deal.stage}</td>
            <td class="amount-cell">$${deal.amount.toFixed(1)}M</td>
            <td>${deal.sector}</td>
        `;

        tr.addEventListener('click', () => {
            showDealDetails(deal);
        });

        tbody.appendChild(tr);
    });

    document.getElementById('tableResultCount').textContent = 
        `Showing ${filteredDeals.length} of ${allDeals.length} deals`;
}

// Show deal details (simple alert for now)
function showDealDetails(deal) {
    const details = `
Company: ${deal.company}
Country: ${deal.country}
Stage: ${deal.stage}
Amount: $${deal.amount}M
Sector: ${deal.sector}
Investors: ${deal.investors || 'N/A'}
    `;
    alert(details.trim());
}

// Render charts
function renderCharts() {
    renderSectorChart();
    renderStageChart();
    renderGeoChart();
    renderGeoChartNonUS();
}

// Get Chart.js default config for dark theme
function getChartDefaults() {
    return {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: {
                labels: {
                    color: '#8a99ab',
                    font: {
                        size: 12
                    }
                }
            },
            tooltip: {
                backgroundColor: '#1e2936',
                titleColor: '#ffffff',
                bodyColor: '#8a99ab',
                borderColor: '#2a3a4f',
                borderWidth: 1
            }
        },
        scales: {
            x: {
                ticks: {
                    color: '#8a99ab'
                },
                grid: {
                    color: 'rgba(42, 58, 79, 0.5)'
                }
            },
            y: {
                ticks: {
                    color: '#8a99ab'
                },
                grid: {
                    color: 'rgba(42, 58, 79, 0.5)'
                }
            }
        }
    };
}

// Render sector chart
function renderSectorChart() {
    const sectorData = {};
    allDeals.forEach(deal => {
        if (!sectorData[deal.sector]) {
            sectorData[deal.sector] = 0;
        }
        sectorData[deal.sector] += deal.amount;
    });

    const sortedSectors = Object.entries(sectorData)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10);

    const ctx = document.getElementById('sectorChart').getContext('2d');
    
    if (charts.sector) {
        charts.sector.destroy();
    }

    const defaults = getChartDefaults();
    charts.sector = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: sortedSectors.map(s => s[0]),
            datasets: [{
                label: 'Capital Deployed ($M)',
                data: sortedSectors.map(s => s[1]),
                backgroundColor: CHART_COLORS[0],
                borderRadius: 6
            }]
        },
        options: {
            ...defaults,
            indexAxis: 'y',
            plugins: {
                ...defaults.plugins,
                legend: {
                    display: false
                },
                tooltip: {
                    ...defaults.plugins.tooltip,
                    callbacks: {
                        label: (context) => `$${context.parsed.x.toFixed(1)}M`
                    }
                }
            },
            scales: {
                x: {
                    ...defaults.scales.x,
                    beginAtZero: true,
                    ticks: {
                        ...defaults.scales.x.ticks,
                        callback: (value) => `$${value}M`
                    }
                },
                y: {
                    ...defaults.scales.y
                }
            },
            onClick: (event, elements) => {
                if (elements.length > 0) {
                    const index = elements[0].index;
                    const sector = sortedSectors[index][0];
                    
                    // Add to selected filters if not already selected
                    if (!selectedFilters.sector.includes(sector)) {
                        selectedFilters.sector = [sector];
                        updateFilterButtonText('sector');
                        
                        // Update checkbox UI
                        const dropdown = document.getElementById('sectorFilterDropdown');
                        dropdown.querySelectorAll('.multi-select-option').forEach(opt => {
                            if (opt.dataset.value === sector) {
                                opt.classList.add('checked');
                            } else if (opt.dataset.value !== 'all') {
                                opt.classList.remove('checked');
                            }
                        });
                        
                        applyFilters();
                    }
                }
            }
        }
    });
}

// Render stage chart
function renderStageChart() {
    const stageData = {};
    allDeals.forEach(deal => {
        if (!stageData[deal.stage]) {
            stageData[deal.stage] = 0;
        }
        stageData[deal.stage]++;
    });

    const sortedStages = Object.entries(stageData)
        .sort((a, b) => b[1] - a[1]);

    const ctx = document.getElementById('stageChart').getContext('2d');
    
    if (charts.stage) {
        charts.stage.destroy();
    }

    const defaults = getChartDefaults();
    charts.stage = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: sortedStages.map(s => s[0]),
            datasets: [{
                data: sortedStages.map(s => s[1]),
                backgroundColor: CHART_COLORS,
                borderWidth: 2,
                borderColor: '#1e2936'
            }]
        },
        options: {
            ...defaults,
            plugins: {
                ...defaults.plugins,
                legend: {
                    position: 'right',
                    labels: {
                        ...defaults.plugins.legend.labels,
                        padding: 10,
                        font: {
                            size: 11
                        }
                    }
                },
                tooltip: {
                    ...defaults.plugins.tooltip,
                    callbacks: {
                        label: (context) => {
                            const label = context.label || '';
                            const value = context.parsed || 0;
                            const total = context.dataset.data.reduce((a, b) => a + b, 0);
                            const percentage = ((value / total) * 100).toFixed(1);
                            return `${label}: ${value} (${percentage}%)`;
                        }
                    }
                }
            },
            scales: {
                x: { display: false },
                y: { display: false }
            },
            onClick: (event, elements) => {
                if (elements.length > 0) {
                    const index = elements[0].index;
                    const stage = sortedStages[index][0];
                    
                    // Add to selected filters if not already selected
                    if (!selectedFilters.stage.includes(stage)) {
                        selectedFilters.stage = [stage];
                        updateFilterButtonText('stage');
                        
                        // Update checkbox UI
                        const dropdown = document.getElementById('stageFilterDropdown');
                        dropdown.querySelectorAll('.multi-select-option').forEach(opt => {
                            if (opt.dataset.value === stage) {
                                opt.classList.add('checked');
                            } else if (opt.dataset.value !== 'all') {
                                opt.classList.remove('checked');
                            }
                        });
                        
                        applyFilters();
                    }
                }
            }
        }
    });
}

// Render geographic chart
function renderGeoChart() {
    const countryData = {};
    allDeals.forEach(deal => {
        if (!countryData[deal.country]) {
            countryData[deal.country] = 0;
        }
        countryData[deal.country] += deal.amount;
    });

    const sortedCountries = Object.entries(countryData)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10);

    const ctx = document.getElementById('geoChart').getContext('2d');
    
    if (charts.geo) {
        charts.geo.destroy();
    }

    const defaults = getChartDefaults();
    charts.geo = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: sortedCountries.map(c => c[0]),
            datasets: [{
                label: 'Capital ($M)',
                data: sortedCountries.map(c => c[1]),
                backgroundColor: CHART_COLORS[0],
                borderRadius: 6
            }]
        },
        options: {
            ...defaults,
            plugins: {
                ...defaults.plugins,
                legend: {
                    display: false
                },
                tooltip: {
                    ...defaults.plugins.tooltip,
                    callbacks: {
                        label: (context) => `$${context.parsed.y.toFixed(1)}M`
                    }
                }
            },
            scales: {
                ...defaults.scales,
                y: {
                    ...defaults.scales.y,
                    beginAtZero: true,
                    ticks: {
                        ...defaults.scales.y.ticks,
                        callback: (value) => `$${value}M`
                    }
                }
            },
            onClick: (event, elements) => {
                if (elements.length > 0) {
                    const index = elements[0].index;
                    const country = sortedCountries[index][0];
                    
                    // Add to selected filters if not already selected
                    if (!selectedFilters.country.includes(country)) {
                        selectedFilters.country = [country];
                        updateFilterButtonText('country');
                        
                        // Update checkbox UI
                        const dropdown = document.getElementById('countryFilterDropdown');
                        dropdown.querySelectorAll('.multi-select-option').forEach(opt => {
                            if (opt.dataset.value === country) {
                                opt.classList.add('checked');
                            } else if (opt.dataset.value !== 'all') {
                                opt.classList.remove('checked');
                            }
                        });
                        
                        applyFilters();
                    }
                }
            }
        }
    });
}

// Render non-US geographic chart
function renderGeoChartNonUS() {
    // Filter out US deals
    const nonUSDeals = allDeals.filter(deal => deal.country !== 'USA' && deal.country !== 'US');
    
    const countryData = {};
    nonUSDeals.forEach(deal => {
        if (!countryData[deal.country]) {
            countryData[deal.country] = 0;
        }
        countryData[deal.country] += deal.amount;
    });

    const sortedCountries = Object.entries(countryData)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10);

    const ctx = document.getElementById('geoChartNonUS').getContext('2d');
    
    if (charts.geoNonUS) {
        charts.geoNonUS.destroy();
    }

    const defaults = getChartDefaults();
    charts.geoNonUS = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: sortedCountries.map(c => c[0]),
            datasets: [{
                label: 'Capital ($M)',
                data: sortedCountries.map(c => c[1]),
                backgroundColor: CHART_COLORS[0],
                borderRadius: 6
            }]
        },
        options: {
            ...defaults,
            plugins: {
                ...defaults.plugins,
                legend: {
                    display: false
                },
                tooltip: {
                    ...defaults.plugins.tooltip,
                    callbacks: {
                        label: (context) => `$${context.parsed.y.toFixed(1)}M`
                    }
                }
            },
            scales: {
                ...defaults.scales,
                y: {
                    ...defaults.scales.y,
                    beginAtZero: true,
                    ticks: {
                        ...defaults.scales.y.ticks,
                        callback: (value) => `$${value}M`
                    }
                }
            },
            onClick: (event, elements) => {
                if (elements.length > 0) {
                    const index = elements[0].index;
                    const country = sortedCountries[index][0];
                    
                    // Add to selected filters if not already selected
                    if (!selectedFilters.country.includes(country)) {
                        selectedFilters.country = [country];
                        updateFilterButtonText('country');
                        
                        // Update checkbox UI
                        const dropdown = document.getElementById('countryFilterDropdown');
                        dropdown.querySelectorAll('.multi-select-option').forEach(opt => {
                            if (opt.dataset.value === country) {
                                opt.classList.add('checked');
                            } else if (opt.dataset.value !== 'all') {
                                opt.classList.remove('checked');
                            }
                        });
                        
                        applyFilters();
                    }
                }
            }
        }
    });
}



// Auto-refresh functions (optional, off by default)
function startAutoRefresh() {
    if (autoRefreshInterval) return; // Already enabled
    
    autoRefreshInterval = setInterval(() => {
        console.log('🔄 Auto-refresh triggered');
        refreshData();
    }, AUTO_REFRESH_INTERVAL);
    console.log('✅ Auto-refresh enabled (30s interval)');
}

function stopAutoRefresh() {
    if (autoRefreshInterval) {
        clearInterval(autoRefreshInterval);
        autoRefreshInterval = null;
        console.log('⏸️ Auto-refresh disabled');
    }
}

// Update last updated timestamp
function updateLastUpdated() {
    const now = new Date();
    const timeString = now.toLocaleTimeString('en-US', { 
        hour: '2-digit', 
        minute: '2-digit',
        second: '2-digit'
    });
    document.getElementById('lastUpdated').textContent = timeString;
}

// Show/hide states
function showDashboard() {
    document.getElementById('loadingState').style.display = 'none';
    document.getElementById('errorState').style.display = 'none';
    document.getElementById('dashboardContent').style.display = 'block';
}

function showError(message) {
    document.getElementById('errorMessage').textContent = message;
    document.getElementById('loadingState').style.display = 'none';
    document.getElementById('errorState').style.display = 'flex';
    document.getElementById('dashboardContent').style.display = 'none';
}

// Utility: Debounce
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}