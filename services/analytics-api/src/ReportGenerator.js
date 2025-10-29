/**
 * ReportGenerator.js
 * 
 * Automated report generation for dropshipping business analytics.
 * Creates PDF reports, Excel exports, and email summaries with charts and insights.
 */

const fs = require('fs').promises;
const path = require('path');
const moment = require('moment');
const winston = require('winston');
const PDFDocument = require('pdfkit');
const ExcelJS = require('exceljs');
const nodemailer = require('nodemailer');
// const ChartJSNodeCanvas = require('chartjs-node-canvas'); // DISABLED - CANVAS DEPENDENCY REMOVED

class ReportGenerator {
    constructor() {
        this.logger = winston.createLogger({
            level: 'info',
            format: winston.format.combine(
                winston.format.timestamp(),
                winston.format.json()
            ),
            transports: [
                new winston.transports.File({ filename: 'logs/report-generator.log' }),
                new winston.transports.Console()
            ]
        });

        this.dataPath = path.join(__dirname, '../../../data');
        this.reportsPath = path.join(__dirname, '../../../reports');
        // this.chartRenderer = new ChartJSNodeCanvas({ width: 800, height: 400 }); // DISABLED - CANVAS DEPENDENCY REMOVED
        this.chartRenderer = null; // Charts disabled for now - focus on core automation!
        
        // Email configuration
        this.emailConfig = {
            host: process.env.SMTP_HOST || 'smtp.gmail.com',
            port: process.env.SMTP_PORT || 587,
            secure: false,
            auth: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS
            }
        };

        this.ensureReportsDirectory();
    }

    /**
     * Generate comprehensive business report
     */
    async generateBusinessReport(type = 'weekly', format = 'pdf', options = {}) {
        try {
            this.logger.info(`Generating ${type} business report in ${format} format`);

            // Gather data
            const reportData = await this.gatherReportData(type);
            
            // Generate report based on format
            let reportPath;
            switch (format.toLowerCase()) {
                case 'pdf':
                    reportPath = await this.generatePDFReport(reportData, type, options);
                    break;
                case 'excel':
                    reportPath = await this.generateExcelReport(reportData, type, options);
                    break;
                case 'html':
                    reportPath = await this.generateHTMLReport(reportData, type, options);
                    break;
                default:
                    throw new Error(`Unsupported report format: ${format}`);
            }

            this.logger.info(`Report generated successfully: ${reportPath}`);
            return {
                success: true,
                reportPath,
                type,
                format,
                generatedAt: new Date().toISOString()
            };

        } catch (error) {
            this.logger.error('Error generating business report:', error);
            throw new Error(`Report generation failed: ${error.message}`);
        }
    }

    /**
     * Generate and email automated reports
     */
    async generateAndEmailReport(recipients, type = 'weekly', options = {}) {
        try {
            // Generate PDF report
            const pdfReport = await this.generateBusinessReport(type, 'pdf', options);
            
            // Generate Excel report
            const excelReport = await this.generateBusinessReport(type, 'excel', options);
            
            // Send email with attachments
            const emailResult = await this.sendReportEmail(
                recipients,
                type,
                [pdfReport.reportPath, excelReport.reportPath],
                options
            );

            return {
                success: true,
                pdfReport: pdfReport.reportPath,
                excelReport: excelReport.reportPath,
                emailSent: emailResult.success,
                recipients,
                generatedAt: new Date().toISOString()
            };

        } catch (error) {
            this.logger.error('Error generating and emailing report:', error);
            throw new Error(`Report email generation failed: ${error.message}`);
        }
    }

    /**
     * Gather data for report generation
     */
    async gatherReportData(type) {
        const timeframe = this.getTimeframeForType(type);
        
        // Load all necessary data
        const [orders, catalog, tracking, metrics] = await Promise.all([
            this.loadJsonData('orders.json'),
            this.loadJsonData('catalog.json'),
            this.loadJsonData('tracking.json'),
            this.loadJsonData('metrics.json')
        ]);

        const startDate = this.getStartDate(timeframe);
        const filteredOrders = this.filterByDate(orders, startDate);

        // Calculate key metrics
        const summary = this.calculateSummaryMetrics(filteredOrders);
        const profitAnalysis = this.calculateProfitAnalysis(filteredOrders);
        const productPerformance = this.calculateProductPerformance(filteredOrders, catalog);
        const trends = this.calculateTrends(filteredOrders);
        const fulfillmentMetrics = this.calculateFulfillmentMetrics(filteredOrders, tracking);

        return {
            type,
            timeframe,
            period: {
                start: startDate.format('YYYY-MM-DD'),
                end: moment().format('YYYY-MM-DD')
            },
            summary,
            profitAnalysis,
            productPerformance,
            trends,
            fulfillmentMetrics,
            generatedAt: new Date().toISOString()
        };
    }

    /**
     * Generate PDF report
     */
    async generatePDFReport(data, type, options = {}) {
        const filename = `${type}-report-${moment().format('YYYY-MM-DD')}.pdf`;
        const reportPath = path.join(this.reportsPath, filename);

        const doc = new PDFDocument({ margin: 50 });
        const stream = require('fs').createWriteStream(reportPath);
        doc.pipe(stream);

        // Header
        doc.fontSize(24).text('Dropshipping Business Report', { align: 'center' });
        doc.fontSize(16).text(`${type.charAt(0).toUpperCase() + type.slice(1)} Report`, { align: 'center' });
        doc.fontSize(12).text(`Period: ${data.period.start} to ${data.period.end}`, { align: 'center' });
        doc.text(`Generated: ${moment().format('YYYY-MM-DD HH:mm:ss')}`, { align: 'center' });
        doc.moveDown(2);

        // Executive Summary
        doc.fontSize(18).text('Executive Summary', { underline: true });
        doc.moveDown();
        doc.fontSize(12);
        doc.text(`Total Orders: ${data.summary.totalOrders}`);
        doc.text(`Total Revenue: $${data.summary.totalRevenue.toFixed(2)}`);
        doc.text(`Total Profit: $${data.summary.totalProfit.toFixed(2)}`);
        doc.text(`Profit Margin: ${data.summary.profitMargin.toFixed(1)}%`);
        doc.text(`Average Order Value: $${data.summary.avgOrderValue.toFixed(2)}`);
        doc.moveDown();

        // Key Performance Indicators
        doc.addPage();
        doc.fontSize(18).text('Key Performance Indicators', { underline: true });
        doc.moveDown();
        doc.fontSize(12);
        
        // Revenue and Profit Chart
        const revenueChartBuffer = await this.generateRevenueChart(data.trends);
        if (revenueChartBuffer) {
            doc.image(revenueChartBuffer, { width: 500 });
            doc.moveDown();
        }

        // Profit Analysis
        doc.text('Profit Breakdown:', { underline: true });
        doc.text(`Gross Profit: $${data.profitAnalysis.grossProfit.toFixed(2)}`);
        doc.text(`Operating Costs: $${data.profitAnalysis.operatingCosts.toFixed(2)}`);
        doc.text(`Net Profit: $${data.profitAnalysis.netProfit.toFixed(2)}`);
        doc.text(`ROI: ${data.profitAnalysis.roi.toFixed(1)}%`);
        doc.moveDown();

        // Top Products
        doc.addPage();
        doc.fontSize(18).text('Top Performing Products', { underline: true });
        doc.moveDown();
        doc.fontSize(12);
        
        if (data.productPerformance.topProducts.length > 0) {
            data.productPerformance.topProducts.slice(0, 10).forEach((product, index) => {
                doc.text(`${index + 1}. ${product.name || product.productId}`);
                doc.text(`   Revenue: $${product.revenue.toFixed(2)} | Orders: ${product.orders} | Profit: $${product.profit.toFixed(2)}`);
                doc.moveDown(0.5);
            });
        }

        // Fulfillment Performance
        doc.addPage();
        doc.fontSize(18).text('Fulfillment Performance', { underline: true });
        doc.moveDown();
        doc.fontSize(12);
        doc.text(`Average Processing Time: ${data.fulfillmentMetrics.avgProcessingTime.toFixed(1)} hours`);
        doc.text(`Average Delivery Time: ${data.fulfillmentMetrics.avgDeliveryTime.toFixed(1)} days`);
        doc.text(`Fulfillment Rate: ${data.fulfillmentMetrics.fulfillmentRate.toFixed(1)}%`);
        doc.text(`On-Time Delivery: ${data.fulfillmentMetrics.onTimeDelivery.toFixed(1)}%`);

        // Recommendations
        doc.addPage();
        doc.fontSize(18).text('Recommendations', { underline: true });
        doc.moveDown();
        doc.fontSize(12);
        
        const recommendations = this.generateRecommendations(data);
        recommendations.forEach((rec, index) => {
            doc.text(`${index + 1}. ${rec.title}`);
            doc.text(`   ${rec.description}`, { indent: 20 });
            doc.text(`   Impact: ${rec.impact}`, { indent: 20 });
            doc.moveDown();
        });

        doc.end();

        return new Promise((resolve, reject) => {
            stream.on('finish', () => resolve(reportPath));
            stream.on('error', reject);
        });
    }

    /**
     * Generate Excel report
     */
    async generateExcelReport(data, type, options = {}) {
        const filename = `${type}-report-${moment().format('YYYY-MM-DD')}.xlsx`;
        const reportPath = path.join(this.reportsPath, filename);

        const workbook = new ExcelJS.Workbook();
        
        // Summary Sheet
        const summarySheet = workbook.addWorksheet('Summary');
        summarySheet.addRow(['Dropshipping Business Report']);
        summarySheet.addRow([`${type.charAt(0).toUpperCase() + type.slice(1)} Report`]);
        summarySheet.addRow([`Period: ${data.period.start} to ${data.period.end}`]);
        summarySheet.addRow([]);
        
        summarySheet.addRow(['Metric', 'Value']);
        summarySheet.addRow(['Total Orders', data.summary.totalOrders]);
        summarySheet.addRow(['Total Revenue', `$${data.summary.totalRevenue.toFixed(2)}`]);
        summarySheet.addRow(['Total Costs', `$${data.summary.totalCosts.toFixed(2)}`]);
        summarySheet.addRow(['Total Profit', `$${data.summary.totalProfit.toFixed(2)}`]);
        summarySheet.addRow(['Profit Margin', `${data.summary.profitMargin.toFixed(1)}%`]);
        summarySheet.addRow(['Average Order Value', `$${data.summary.avgOrderValue.toFixed(2)}`]);

        // Product Performance Sheet
        const productsSheet = workbook.addWorksheet('Product Performance');
        productsSheet.addRow(['Product ID', 'Name', 'Revenue', 'Cost', 'Profit', 'Orders', 'Margin %']);
        
        data.productPerformance.topProducts.forEach(product => {
            productsSheet.addRow([
                product.productId,
                product.name || '',
                product.revenue,
                product.cost,
                product.profit,
                product.orders,
                product.margin
            ]);
        });

        // Daily Trends Sheet
        const trendsSheet = workbook.addWorkbook('Daily Trends');
        trendsSheet.addRow(['Date', 'Orders', 'Revenue', 'Profit']);
        
        if (data.trends.daily) {
            data.trends.daily.forEach(day => {
                trendsSheet.addRow([day.date, day.orders, day.revenue, day.profit]);
            });
        }

        // Fulfillment Sheet
        const fulfillmentSheet = workbook.addWorksheet('Fulfillment');
        fulfillmentSheet.addRow(['Metric', 'Value']);
        fulfillmentSheet.addRow(['Average Processing Time (hours)', data.fulfillmentMetrics.avgProcessingTime]);
        fulfillmentSheet.addRow(['Average Delivery Time (days)', data.fulfillmentMetrics.avgDeliveryTime]);
        fulfillmentSheet.addRow(['Fulfillment Rate (%)', data.fulfillmentMetrics.fulfillmentRate]);
        fulfillmentSheet.addRow(['On-Time Delivery (%)', data.fulfillmentMetrics.onTimeDelivery]);

        // Style the workbook
        summarySheet.getCell('A1').font = { bold: true, size: 16 };
        summarySheet.getCell('A2').font = { bold: true, size: 14 };
        
        // Auto-fit columns
        [summarySheet, productsSheet, trendsSheet, fulfillmentSheet].forEach(sheet => {
            sheet.columns.forEach(column => {
                column.width = 15;
            });
        });

        await workbook.xlsx.writeFile(reportPath);
        return reportPath;
    }

    /**
     * Generate HTML report
     */
    async generateHTMLReport(data, type, options = {}) {
        const filename = `${type}-report-${moment().format('YYYY-MM-DD')}.html`;
        const reportPath = path.join(this.reportsPath, filename);

        const html = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Dropshipping Business Report</title>
    <style>
        body { font-family: Arial, sans-serif; margin: 20px; color: #333; }
        .header { text-align: center; margin-bottom: 30px; }
        .metric { display: inline-block; margin: 10px 20px; padding: 15px; border: 1px solid #ddd; border-radius: 5px; }
        .metric-value { font-size: 24px; font-weight: bold; color: #2e7d32; }
        .metric-label { font-size: 14px; color: #666; }
        .section { margin: 30px 0; }
        .section h2 { border-bottom: 2px solid #2e7d32; padding-bottom: 5px; }
        table { width: 100%; border-collapse: collapse; margin: 15px 0; }
        th, td { padding: 10px; text-align: left; border-bottom: 1px solid #ddd; }
        th { background-color: #f5f5f5; font-weight: bold; }
        .positive { color: #2e7d32; }
        .negative { color: #d32f2f; }
    </style>
</head>
<body>
    <div class="header">
        <h1>Dropshipping Business Report</h1>
        <h2>${type.charAt(0).toUpperCase() + type.slice(1)} Report</h2>
        <p>Period: ${data.period.start} to ${data.period.end}</p>
        <p>Generated: ${moment().format('YYYY-MM-DD HH:mm:ss')}</p>
    </div>

    <div class="section">
        <h2>Key Metrics</h2>
        <div class="metric">
            <div class="metric-value">${data.summary.totalOrders}</div>
            <div class="metric-label">Total Orders</div>
        </div>
        <div class="metric">
            <div class="metric-value">$${data.summary.totalRevenue.toFixed(2)}</div>
            <div class="metric-label">Revenue</div>
        </div>
        <div class="metric">
            <div class="metric-value">$${data.summary.totalProfit.toFixed(2)}</div>
            <div class="metric-label">Profit</div>
        </div>
        <div class="metric">
            <div class="metric-value">${data.summary.profitMargin.toFixed(1)}%</div>
            <div class="metric-label">Profit Margin</div>
        </div>
    </div>

    <div class="section">
        <h2>Top Products</h2>
        <table>
            <thead>
                <tr>
                    <th>Product</th>
                    <th>Revenue</th>
                    <th>Orders</th>
                    <th>Profit</th>
                    <th>Margin</th>
                </tr>
            </thead>
            <tbody>
                ${data.productPerformance.topProducts.slice(0, 10).map(product => `
                    <tr>
                        <td>${product.name || product.productId}</td>
                        <td>$${product.revenue.toFixed(2)}</td>
                        <td>${product.orders}</td>
                        <td>$${product.profit.toFixed(2)}</td>
                        <td>${product.margin.toFixed(1)}%</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    </div>

    <div class="section">
        <h2>Fulfillment Performance</h2>
        <table>
            <tr>
                <td>Average Processing Time</td>
                <td>${data.fulfillmentMetrics.avgProcessingTime.toFixed(1)} hours</td>
            </tr>
            <tr>
                <td>Average Delivery Time</td>
                <td>${data.fulfillmentMetrics.avgDeliveryTime.toFixed(1)} days</td>
            </tr>
            <tr>
                <td>Fulfillment Rate</td>
                <td>${data.fulfillmentMetrics.fulfillmentRate.toFixed(1)}%</td>
            </tr>
            <tr>
                <td>On-Time Delivery</td>
                <td>${data.fulfillmentMetrics.onTimeDelivery.toFixed(1)}%</td>
            </tr>
        </table>
    </div>
</body>
</html>`;

        await fs.writeFile(reportPath, html);
        return reportPath;
    }

    /**
     * Send report via email
     */
    async sendReportEmail(recipients, type, attachments, options = {}) {
        if (!this.emailConfig.auth.user || !this.emailConfig.auth.pass) {
            throw new Error('Email configuration not set');
        }

        const transporter = nodemailer.createTransporter(this.emailConfig);
        
        const subject = `${type.charAt(0).toUpperCase() + type.slice(1)} Dropshipping Report - ${moment().format('YYYY-MM-DD')}`;
        
        const htmlContent = await this.generateEmailHTML(type);
        
        const mailOptions = {
            from: this.emailConfig.auth.user,
            to: Array.isArray(recipients) ? recipients.join(', ') : recipients,
            subject,
            html: htmlContent,
            attachments: attachments.map(filePath => ({
                filename: path.basename(filePath),
                path: filePath
            }))
        };

        try {
            const result = await transporter.sendMail(mailOptions);
            this.logger.info(`Report email sent successfully to ${recipients}`);
            return { success: true, messageId: result.messageId };
        } catch (error) {
            this.logger.error('Error sending report email:', error);
            throw new Error(`Email sending failed: ${error.message}`);
        }
    }

    /**
     * Generate email HTML content
     */
    async generateEmailHTML(type) {
        return `
<!DOCTYPE html>
<html>
<head>
    <style>
        body { font-family: Arial, sans-serif; margin: 0; padding: 20px; background-color: #f5f5f5; }
        .container { max-width: 600px; margin: 0 auto; background-color: white; padding: 30px; border-radius: 10px; }
        .header { text-align: center; margin-bottom: 30px; }
        .header h1 { color: #2e7d32; margin: 0; }
        .content { line-height: 1.6; }
        .footer { margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd; text-align: center; color: #666; }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>📊 ${type.charAt(0).toUpperCase() + type.slice(1)} Business Report</h1>
            <p>Your automated dropshipping analytics</p>
        </div>
        
        <div class="content">
            <p>Hi there! 👋</p>
            
            <p>Your ${type} dropshipping business report is ready! This automated report includes:</p>
            
            <ul>
                <li>📈 Revenue and profit analysis</li>
                <li>🏆 Top performing products</li>
                <li>📦 Fulfillment performance metrics</li>
                <li>💡 Business optimization recommendations</li>
            </ul>
            
            <p>The reports are attached in both PDF and Excel formats for your convenience.</p>
            
            <p><strong>Key highlights will be included in future email versions.</strong></p>
            
            <p>Keep up the great work! 🚀</p>
        </div>
        
        <div class="footer">
            <p>Generated automatically by your Dropshipping Analytics System</p>
            <p>${moment().format('YYYY-MM-DD HH:mm:ss')}</p>
        </div>
    </div>
</body>
</html>`;
    }

    /**
     * Generate revenue chart
     */
    async generateRevenueChart(trends) {
        if (!trends.daily || trends.daily.length === 0) return null;

        const configuration = {
            type: 'line',
            data: {
                labels: trends.daily.map(d => moment(d.date).format('MM/DD')),
                datasets: [{
                    label: 'Revenue',
                    data: trends.daily.map(d => d.revenue),
                    borderColor: 'rgb(46, 125, 50)',
                    backgroundColor: 'rgba(46, 125, 50, 0.1)',
                    tension: 0.1
                }, {
                    label: 'Profit',
                    data: trends.daily.map(d => d.profit),
                    borderColor: 'rgb(76, 175, 80)',
                    backgroundColor: 'rgba(76, 175, 80, 0.1)',
                    tension: 0.1
                }]
            },
            options: {
                responsive: true,
                plugins: {
                    title: {
                        display: true,
                        text: 'Revenue and Profit Trends'
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        ticks: {
                            callback: function(value) {
                                return '$' + value.toFixed(2);
                            }
                        }
                    }
                }
            }
        };

        try {
            return await this.chartRenderer.renderToBuffer(configuration);
        } catch (error) {
            this.logger.warn('Could not generate revenue chart:', error.message);
            return null;
        }
    }

    /**
     * Generate business recommendations
     */
    generateRecommendations(data) {
        const recommendations = [];

        // Profit margin recommendations
        if (data.summary.profitMargin < 20) {
            recommendations.push({
                title: 'Improve Profit Margins',
                description: 'Your current profit margin is below optimal levels. Consider increasing prices or finding better suppliers.',
                impact: 'High'
            });
        }

        // Product performance recommendations
        if (data.productPerformance.topProducts.length > 0) {
            const topProduct = data.productPerformance.topProducts[0];
            recommendations.push({
                title: 'Scale Top Performer',
                description: `${topProduct.name || topProduct.productId} is your best performer. Consider increasing marketing spend for this product.`,
                impact: 'Medium'
            });
        }

        // Fulfillment recommendations
        if (data.fulfillmentMetrics.onTimeDelivery < 90) {
            recommendations.push({
                title: 'Improve Delivery Performance',
                description: 'On-time delivery rate needs improvement. Consider working with faster suppliers or setting more realistic delivery expectations.',
                impact: 'High'
            });
        }

        // Growth recommendations
        if (data.trends.growth && data.trends.growth.revenue > 0) {
            recommendations.push({
                title: 'Capitalize on Growth',
                description: 'You\'re experiencing positive growth. Consider expanding your product catalog or increasing inventory.',
                impact: 'Medium'
            });
        }

        return recommendations;
    }

    /**
     * Helper methods
     */
    async ensureReportsDirectory() {
        try {
            await fs.access(this.reportsPath);
        } catch {
            await fs.mkdir(this.reportsPath, { recursive: true });
        }
    }

    async loadJsonData(filename) {
        try {
            const filePath = path.join(this.dataPath, filename);
            const data = await fs.readFile(filePath, 'utf8');
            return JSON.parse(data);
        } catch (error) {
            this.logger.warn(`Could not load ${filename}:`, error.message);
            return {};
        }
    }

    filterByDate(data, startDate) {
        if (!Array.isArray(data)) return [];
        return data.filter(item => {
            const itemDate = moment(item.created_at || item.timestamp);
            return itemDate.isAfter(startDate);
        });
    }

    getStartDate(timeframe) {
        const now = moment();
        switch (timeframe) {
            case '7d': return now.subtract(7, 'days');
            case '30d': return now.subtract(30, 'days');
            case '90d': return now.subtract(90, 'days');
            case '1y': return now.subtract(1, 'year');
            default: return now.subtract(30, 'days');
        }
    }

    getTimeframeForType(type) {
        switch (type) {
            case 'daily': return '1d';
            case 'weekly': return '7d';
            case 'monthly': return '30d';
            case 'quarterly': return '90d';
            case 'yearly': return '1y';
            default: return '7d';
        }
    }

    // Simplified metric calculations for report generation
    calculateSummaryMetrics(orders) {
        const totalOrders = orders.length;
        const totalRevenue = orders.reduce((sum, order) => sum + (order.total || 0), 0);
        const totalCosts = orders.reduce((sum, order) => sum + (order.cost || 0), 0);
        const totalProfit = totalRevenue - totalCosts;
        const profitMargin = totalRevenue > 0 ? (totalProfit / totalRevenue * 100) : 0;
        const avgOrderValue = totalOrders > 0 ? (totalRevenue / totalOrders) : 0;

        return {
            totalOrders,
            totalRevenue,
            totalCosts,
            totalProfit,
            profitMargin,
            avgOrderValue
        };
    }

    calculateProfitAnalysis(orders) {
        const summary = this.calculateSummaryMetrics(orders);
        const operatingCosts = orders.reduce((sum, order) => sum + (order.transaction_fee || 0) + (order.marketplace_fee || 0), 0);
        
        return {
            grossProfit: summary.totalProfit,
            operatingCosts,
            netProfit: summary.totalProfit - operatingCosts,
            roi: operatingCosts > 0 ? ((summary.totalProfit - operatingCosts) / operatingCosts * 100) : 0
        };
    }

    calculateProductPerformance(orders, catalog) {
        const productStats = {};
        
        orders.forEach(order => {
            if (order.items) {
                order.items.forEach(item => {
                    const productId = item.productId || item.sku;
                    if (!productStats[productId]) {
                        productStats[productId] = {
                            productId,
                            name: item.name,
                            revenue: 0,
                            cost: 0,
                            profit: 0,
                            orders: 0,
                            quantity: 0
                        };
                    }
                    
                    const itemRevenue = (item.price || 0) * (item.quantity || 1);
                    const itemCost = (item.cost || 0) * (item.quantity || 1);
                    
                    productStats[productId].revenue += itemRevenue;
                    productStats[productId].cost += itemCost;
                    productStats[productId].profit += (itemRevenue - itemCost);
                    productStats[productId].orders += 1;
                    productStats[productId].quantity += (item.quantity || 1);
                });
            }
        });

        // Calculate margins and sort
        const topProducts = Object.values(productStats)
            .map(product => ({
                ...product,
                margin: product.revenue > 0 ? ((product.profit / product.revenue) * 100) : 0
            }))
            .sort((a, b) => b.revenue - a.revenue);

        return { topProducts };
    }

    calculateTrends(orders) {
        const dailyStats = {};
        
        orders.forEach(order => {
            const date = moment(order.created_at).format('YYYY-MM-DD');
            if (!dailyStats[date]) {
                dailyStats[date] = { date, orders: 0, revenue: 0, profit: 0 };
            }
            
            dailyStats[date].orders += 1;
            dailyStats[date].revenue += (order.total || 0);
            dailyStats[date].profit += ((order.total || 0) - (order.cost || 0));
        });

        const daily = Object.values(dailyStats).sort((a, b) => a.date.localeCompare(b.date));
        
        return { daily };
    }

    calculateFulfillmentMetrics(orders, tracking) {
        const trackingData = tracking.shipments || [];
        
        const processingTimes = [];
        const deliveryTimes = [];
        let onTimeCount = 0;
        let totalDelivered = 0;

        orders.forEach(order => {
            const shipment = trackingData.find(s => s.orderId === order.id);
            if (shipment) {
                if (shipment.shipped_at) {
                    const processingTime = moment(shipment.shipped_at).diff(moment(order.created_at), 'hours');
                    processingTimes.push(processingTime);
                }
                
                if (shipment.delivered_at) {
                    totalDelivered++;
                    const deliveryTime = moment(shipment.delivered_at).diff(moment(order.created_at), 'days');
                    deliveryTimes.push(deliveryTime);
                    
                    if (shipment.estimated_delivery && moment(shipment.delivered_at).isSameOrBefore(moment(shipment.estimated_delivery))) {
                        onTimeCount++;
                    }
                }
            }
        });

        return {
            avgProcessingTime: processingTimes.length > 0 ? processingTimes.reduce((sum, time) => sum + time, 0) / processingTimes.length : 0,
            avgDeliveryTime: deliveryTimes.length > 0 ? deliveryTimes.reduce((sum, time) => sum + time, 0) / deliveryTimes.length : 0,
            fulfillmentRate: orders.length > 0 ? (totalDelivered / orders.length * 100) : 0,
            onTimeDelivery: totalDelivered > 0 ? (onTimeCount / totalDelivered * 100) : 0
        };
    }
}

module.exports = ReportGenerator;